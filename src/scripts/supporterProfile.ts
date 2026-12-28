import { setLoadingStatus } from '../lib/loadingStatus.mjs';
import { supportTier } from '../lib/supportCatalog.mjs';
import { supporterAvatar } from '../lib/supportView.mjs';
import {
  failureMessage,
  isExpiredLink,
  isStaleVersion,
  ProfileRequestError,
  verificationNotice,
} from '../lib/supporterProfileFlow.mjs';

window.addEventListener('hashchange', () => window.location.reload());

const root = document.querySelector<HTMLElement>('[data-supporter-profile]');
if (root) {
  const page = root;
  const base = new URL(page.dataset.apiBase!);
  const fragment = location.hash.slice(1);
  const verifying = fragment.startsWith('verify=');
  const token = verifying ? fragment.slice(7) : fragment;

  const el = <T extends Element = HTMLElement>(selector: string) => page.querySelector<T>(selector)!;
  const maybe = <T extends Element = HTMLElement>(selector: string) => page.querySelector<T>(selector);

  const loadingCard = el('[data-profile-loading]');
  const stepper = el('[data-profile-stepper]');
  const status = el('[data-profile-status]');
  const verifyCard = el('[data-verify-card]');
  const formWorkspace = el('[data-form-workspace]');
  const form = el<HTMLFormElement>('[data-profile-form]');
  const nameInput = el<HTMLInputElement>('[name=name]');
  const emailInput = el<HTMLInputElement>('[name=email]');
  const publicMessageInput = el<HTMLInputElement>('[name=publicMessage]');
  const messageCount = el('[data-message-count]');
  const fileInput = el<HTMLInputElement>('[data-avatar-input]');
  const dropzone = el('[data-avatar-dropzone]');
  const codeInput = el<HTMLInputElement>('[data-email-code]');
  const sendBtn = el<HTMLButtonElement>('[data-code-send]');
  const confirmCodeBtn = el<HTMLButtonElement>('[data-code-confirm]');
  const submitBtn = el<HTMLButtonElement>('[data-profile-submit]');
  const cancelEditBtn = el<HTMLButtonElement>('[data-profile-cancel-edit]');
  const reloadConfirm = el('[data-reload-confirm]');
  const doneSection = el('[data-profile-done]');
  const reissueSection = el('[data-reissue]');
  const reissueForm = el<HTMLFormElement>('[data-reissue-form]');
  const outsideRetryBtn = el<HTMLButtonElement>('[data-profile-outside-retry]');
  const expiryChip = el('[data-expiry-chip]');
  const heroTitle = el('[data-hero-title]');
  const heroLead = el('[data-hero-lead]');
  const metaStrip = el('[data-meta-strip]');

  type ViewState = 'loading' | 'done' | 'form' | 'error' | 'verify';
  type Tone = 'info' | 'success' | 'warning' | 'error';

  let busy = false;
  let dirty = false;
  let version = 0;
  let avatarId = '';
  let objectURL = '';
  let fallbackAvatarUrl = '';
  let verifiedEmail = '';
  let wikiUserId = '';
  let wikiDisplayName = '';
  let existingWikiUserId = '';
  let supporterTierId = 'observer';
  let lastProfileState: { status: string; reason: string } | null = null;
  let savedSnapshot: { name: string; email: string; publicMessage: string; avatarId: string; bindNow: boolean } | null =
    null;
  let resendAt = 0;
  let expired = false;

  const address = () => emailInput.value.trim().toLowerCase();
  const wantsBinding = () => el<HTMLInputElement>('[name=binding]:checked').value === 'now';

  function setViewState(next: ViewState) {
    page.dataset.viewState = next;
    loadingCard.hidden = next !== 'loading';
    doneSection.hidden = next !== 'done';
    formWorkspace.hidden = next !== 'form';
    stepper.hidden = next !== 'form';
    verifyCard.hidden = next !== 'verify';
    metaStrip.hidden = next === 'done';

    if (next === 'done') {
      heroTitle.textContent = '感谢你点亮神椿观测站。';
      heroLead.textContent = '以下是你在神椿观测站感谢名单上的展示档案与当前审核进度。';
    } else if (next === 'verify') {
      heroTitle.textContent = '确认联系邮箱。';
      heroLead.textContent = '确认邮箱后即可返回原资料链接提交审核。';
    } else {
      heroTitle.textContent = '让我们好好感谢你。';
      heroLead.textContent =
        '付款后默认展示你的爱发电昵称与头像。在这里可以自定义神椿观测站感谢墙上的展示信息与寄语。';
    }
  }

  function clearStatus() {
    status.textContent = '';
    status.dataset.error = 'false';
    status.dataset.tone = 'info';
    status.hidden = true;
  }

  function report(message: string, error = false, tone?: Tone) {
    status.textContent = message;
    status.dataset.error = String(error);
    status.dataset.tone = error ? 'error' : tone || 'info';
    status.hidden = !message;
    if (error) {
      status.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
      status.focus({ preventScroll: true });
    }
  }

  function showLoading(label: string) {
    status.dataset.error = 'false';
    status.dataset.tone = 'info';
    status.hidden = false;
    setLoadingStatus(status, label);
  }

  function formatExpiry(raw?: string) {
    if (!raw) return '';
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `链接有效至 ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function currentAvatarSrc() {
    return objectURL || fallbackAvatarUrl;
  }

  function syncAvatarElements() {
    const src = currentAvatarSrc();
    const initial = Array.from(nameInput.value.trim() || '✦')[0] || '✦';
    const previewImg = el<HTMLImageElement>('[data-avatar-preview]');
    const placeholder = el('[data-avatar-placeholder]');
    const triggerLabel = el('[data-avatar-trigger-label]');
    if (src) {
      if (previewImg.getAttribute('src') !== src) previewImg.src = src;
      previewImg.hidden = false;
      placeholder.hidden = true;
      triggerLabel.textContent = '更换头像图片';
    } else {
      previewImg.hidden = true;
      placeholder.hidden = false;
      placeholder.textContent = initial;
      triggerLabel.textContent = '选择头像图片';
    }
  }

  function renderPreviewCards() {
    const displayName = nameInput.value.trim() || '你的展示昵称';
    const message = publicMessageInput.value.trim();
    const initial = Array.from(displayName)[0] || '✦';
    const tierId = supporterTierId || 'observer';
    const tierLabel = supportTier(tierId)?.name || '观测者';
    const hasWiki = Boolean(existingWikiUserId || (wantsBinding() && wikiUserId));
    const src = currentAvatarSrc();

    messageCount.textContent = `${publicMessageInput.value.length} / 60`;
    syncAvatarElements();

    const syncCard = (prefix: 'done-preview' | 'live-preview') => {
      const card = maybe(`[data-${prefix}-card]`);
      if (!card) return;
      card.setAttribute('data-supporter-tier', tierId);
      const nameEl = maybe(`[data-${prefix}-name]`);
      if (nameEl) nameEl.textContent = displayName;
      const tierEl = maybe(`[data-${prefix}-tier]`);
      if (tierEl) tierEl.textContent = tierLabel;
      const wikiEl = maybe(`[data-${prefix}-wiki]`);
      if (wikiEl) wikiEl.hidden = !hasWiki;

      const initEl = maybe(`[data-${prefix}-initial]`);
      const imgEl = maybe<HTMLImageElement>(`[data-${prefix}-avatar]`);
      if (initEl) initEl.textContent = initial;
      if (imgEl && initEl) {
        if (src) {
          if (imgEl.getAttribute('src') !== src) imgEl.src = src;
          imgEl.hidden = false;
          initEl.hidden = true;
        } else {
          imgEl.hidden = true;
          initEl.hidden = false;
        }
      }

      const msgEl = maybe(`[data-${prefix}-message]`);
      if (msgEl) {
        if (message) {
          msgEl.textContent = `“${message}”`;
          msgEl.hidden = false;
          msgEl.classList.remove('sp-wall-card__message--empty');
        } else if (prefix === 'live-preview') {
          msgEl.textContent = '留空则不展示寄语，仅显示昵称与组别。';
          msgEl.hidden = false;
          msgEl.classList.add('sp-wall-card__message--empty');
        } else {
          msgEl.hidden = true;
        }
      }
    };

    syncCard('live-preview');
    syncCard('done-preview');
  }

  function syncStepper(verified: boolean) {
    const hasBasics = Boolean(nameInput.value.trim() && emailInput.value.trim());
    const step1 = maybe('[data-step="1"]');
    const step2 = maybe('[data-step="2"]');
    const step3 = maybe('[data-step="3"]');

    if (step1) step1.dataset.stepState = verified || hasBasics ? 'done' : 'current';
    if (step2) step2.dataset.stepState = verified ? 'done' : hasBasics ? 'current' : 'upcoming';
    if (step3) step3.dataset.stepState = verified ? 'current' : 'upcoming';
  }

  function syncResendLabel() {
    const verified = !!verifiedEmail && verifiedEmail === address();
    const cooling = Date.now() < resendAt;
    sendBtn.disabled = busy || expired || verified || cooling;
    const nextText = cooling ? `${Math.ceil((resendAt - Date.now()) / 1000)} 秒后可重发` : '发送验证码';
    if (sendBtn.textContent !== nextText) sendBtn.textContent = nextText;
  }

  function update() {
    const verified = !!verifiedEmail && verifiedEmail === address();
    el('[data-wiki-step]').hidden = !verified;
    el('[data-code-step]').hidden = verified;
    el('[data-code-verified]').hidden = !verified;
    el('[data-wiki-now]').hidden = !wantsBinding();
    syncResendLabel();
    confirmCodeBtn.disabled = busy || expired || verified;
    codeInput.disabled = busy || expired || verified;
    submitBtn.disabled = busy || expired || !verified || (wantsBinding() && !wikiUserId);
    if (busy) {
      setLoadingStatus(submitBtn, '正在处理…');
    } else {
      submitBtn.textContent = !verified
        ? '验证邮箱后提交审核'
        : wantsBinding() && !wikiUserId
          ? '登录并刷新账号后提交'
          : '提交审核';
    }
    syncStepper(verified);
    renderPreviewCards();
  }

  function lock(value: boolean) {
    busy = value;
    for (const control of page.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button')) {
      if (control.closest('[data-sp-theme-switch]')) continue;
      control.disabled = value;
    }
    update();
  }

  async function request(path: string, body?: unknown, raw = false, personal = true) {
    if (['localhost', '127.0.0.1'].includes(location.hostname) && !['localhost', '127.0.0.1'].includes(base.hostname)) {
      throw new ProfileRequestError('本地资料预览需要连接本地 API。', 'local_api_missing');
    }
    const response = await fetch(new URL('/api/supporters' + path, base), {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        ...(personal ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }),
      },
      body: body === undefined ? undefined : raw ? (body as Blob) : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new ProfileRequestError('服务暂不可用，输入已保留，请稍后重试。', 'service_unavailable', response.status);
    }
    const result = await response.json();
    if (!response.ok) {
      throw new ProfileRequestError(result.error?.message || '请求未完成，请重试。', result.error?.code, response.status);
    }
    return result.data;
  }

  function failed(error: unknown, fallback?: string) {
    report(failureMessage(error, fallback), true);
    if (isExpiredLink(error)) {
      expired = true;
      reissueSection.hidden = false;
      update();
    }
  }

  async function loadWiki() {
    setLoadingStatus(el('[data-wiki-account-status]'), '正在读取登录状态…');
    try {
      const account = await request('/profile/wiki-account');
      wikiUserId = account?.id || '';
      wikiDisplayName = account?.displayName || account?.id || '';
      el('[data-wiki-account-choice]').hidden = !account;
      el('[data-wiki-account-name]').textContent = wikiDisplayName;
      el('[data-wiki-login]').hidden = !!account;
      el('[data-wiki-register]').hidden = !!account;
      el('[data-wiki-account-status]').textContent = existingWikiUserId
        ? '这份贡献已有账号绑定，将保留已有绑定。如需改绑，请联系管理员。'
        : account
          ? '已读取当前登录账号。选择“现在绑定”并提交，绑定申请会随资料审核。'
          : '请在新标签页登录或注册，再回来点击“我已登录，刷新账号”。本页内容会保留。';
    } catch {
      wikiUserId = '';
      wikiDisplayName = '';
      el('[data-wiki-account-status]').textContent =
        '暂时无法读取登录状态，请重试；也可以选择“以后再绑定”提交。';
    }
    update();
  }

  el('[data-wiki-refresh]').addEventListener('click', () => void loadWiki());
  for (const radio of page.querySelectorAll<HTMLInputElement>('[name=binding]')) {
    radio.addEventListener('change', () => {
      dirty = true;
      update();
    });
  }

  async function previewAvatar(id: string) {
    const response = await fetch(new URL('/api/supporters/profile/avatar/' + id, base), {
      headers: { Authorization: 'Bearer ' + token },
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) return;
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = URL.createObjectURL(await response.blob());
    renderPreviewCards();
  }

  function showDone(state: string, reason = '') {
    lastProfileState = { status: state, reason };
    reloadConfirm.hidden = true;
    outsideRetryBtn.hidden = true;
    setViewState('done');
    clearStatus();

    const normalized = state === 'approved' || state === 'rejected' ? state : 'pending';
    const badge = el('[data-done-badge]');
    badge.dataset.state = normalized;
    badge.textContent =
      normalized === 'approved' ? '已通过审核' : normalized === 'rejected' ? '需要修改' : '审核中';

    el('[data-done-title]').textContent =
      normalized === 'approved'
        ? '展示资料已通过审核并公开'
        : normalized === 'rejected'
          ? '展示资料需要修改后重提'
          : '资料已提交，正在等待审核';

    el('[data-done-name]').textContent = nameInput.value.trim();
    el('[data-done-email]').textContent = emailInput.value.trim();
    const msgEl = maybe('[data-done-message]');
    if (msgEl) msgEl.textContent = publicMessageInput.value.trim() || '（未填写）';

    const wikiEl = maybe('[data-done-wiki]');
    if (wikiEl) {
      wikiEl.textContent = existingWikiUserId
        ? wikiDisplayName && wikiUserId === existingWikiUserId
          ? `已绑定（${wikiDisplayName}）`
          : '已绑定 Wiki 账号'
        : wantsBinding() && wikiUserId
          ? `随本次申请绑定（${wikiDisplayName || '当前登录账号'}）`
          : '同邮箱注册/登录后自动关联';
    }

    const selfServiceTip = maybe('[data-done-selfservice]');
    if (selfServiceTip) selfServiceTip.hidden = !existingWikiUserId;

    const verifyNote = el('[data-done-verify]');
    verifyNote.dataset.state = normalized;
    verifyNote.textContent =
      normalized === 'rejected'
        ? `退回原因：${reason || '请按管理员说明修改后重新提交。'}`
        : normalized === 'approved'
          ? '你的自定义展示资料已同步至神椿观测站感谢名单。后续如需修改，提交后将重新审核，审核期间保留当前展示。'
          : '审核通过或需要修改时均会发送邮件通知。无需重复提交，审核期间保留你当前的公开展示。';

    const editLabel = maybe('[data-profile-edit-label]');
    if (editLabel) editLabel.textContent = normalized === 'rejected' ? '修改后重新提交' : '修改资料';

    renderPreviewCards();
  }

  async function load() {
    if (busy) return;
    lock(true);
    reloadConfirm.hidden = true;
    reissueSection.hidden = true;
    outsideRetryBtn.hidden = true;
    clearStatus();
    setViewState('loading');

    try {
      if (!/^[\w-]{40,100}$/.test(token)) {
        throw new ProfileRequestError(
          '请打开爱发电私信或邮件中的完整专属链接，也可以在下方申请补发。',
          'invitation_required',
        );
      }
      const data = await request('/profile');
      const p = data.profile;
      nameInput.value = p?.name || data.person.name || data.person.afdianName || '';
      emailInput.value = p?.email || data.person.email || '';
      publicMessageInput.value = p?.publicMessage ?? data.person.publicMessage ?? '';
      version = p?.version || 0;
      avatarId = p?.avatarId || data.person.avatarId || '';
      supporterTierId = data.person.tier || 'observer';
      fallbackAvatarUrl = supporterAvatar(data.person.afdianAvatar, base.href);
      existingWikiUserId = data.person.wikiUserId || '';
      verifiedEmail = data.emailVerified ? address() : '';
      expired = false;
      dirty = false;

      const expiryText = formatExpiry(data.expiresAt);
      expiryChip.textContent = expiryText;
      expiryChip.hidden = !expiryText;

      el<HTMLInputElement>('[name=afdianAccount]').value = data.person.afdianUserId || '';
      if (avatarId) {
        await previewAvatar(avatarId);
      } else {
        if (objectURL) {
          URL.revokeObjectURL(objectURL);
          objectURL = '';
        }
      }
      await loadWiki();

      const bindNow = el<HTMLInputElement>('[name=binding][value=now]');
      const bindLater = el<HTMLInputElement>('[name=binding][value=later]');
      bindNow.checked = !!p?.wikiUserId && p.wikiUserId === wikiUserId;
      bindLater.checked = !bindNow.checked;

      savedSnapshot = p
        ? {
            name: nameInput.value,
            email: emailInput.value,
            publicMessage: publicMessageInput.value,
            avatarId,
            bindNow: bindNow.checked,
          }
        : null;

      el('[data-code-status]').textContent = verifiedEmail
        ? verificationNotice({ verified: true }, address()).text
        : '请先点击「发送验证码」，再输入邮件中的 6 位数字。验证码 10 分钟内有效。';

      if (p) {
        cancelEditBtn.hidden = false;
        showDone(p.status, p.reason);
      } else {
        lastProfileState = null;
        cancelEditBtn.hidden = true;
        setViewState('form');
        report('请填写展示资料并验证联系邮箱，再选择账号关联方式后提交审核。', false, 'info');
      }
    } catch (error) {
      setViewState('error');
      failed(error);
      outsideRetryBtn.hidden = isExpiredLink(error);
    } finally {
      lock(false);
    }
  }

  async function uploadAvatarFile(selected: File) {
    if (busy) return;
    lock(true);
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(selected.type) || selected.size > 2 * 1024 * 1024) {
        throw new ProfileRequestError('请使用最大 2 MiB 的 PNG、JPEG 或 WebP 图片。', 'invalid_avatar');
      }
      const result = await request('/profile/avatar', selected, true);
      avatarId = result.id;
      await previewAvatar(avatarId);
      dirty = true;
      report('头像已暂存，提交资料后进入审核。', false, 'success');
    } catch (error) {
      failed(error);
    } finally {
      fileInput.value = '';
      lock(false);
    }
  }

  form.addEventListener('input', () => {
    dirty = true;
    reloadConfirm.hidden = true;
    renderPreviewCards();
    syncStepper(!!verifiedEmail && verifiedEmail === address());
  });

  emailInput.addEventListener('input', () => {
    if (verifiedEmail !== address()) {
      verifiedEmail = '';
      codeInput.value = '';
      el('[data-code-status]').textContent = '邮箱已变化，请发送验证码并重新验证。';
    }
    update();
  });

  sendBtn.addEventListener('click', async () => {
    if (busy || !emailInput.reportValidity()) return;
    lock(true);
    try {
      const result = await request('/profile/email', { email: address(), mode: 'code' });
      if (result.verified) verifiedEmail = address();
      else resendAt = Date.now() + (result.retryAfter || 60) * 1000;
      el('[data-code-status]').textContent = verificationNotice(
        { ...result, sent: !result.verified && !result.previewCode },
        address(),
      ).text;
      if (!result.verified) codeInput.focus();
    } catch (error) {
      el('[data-code-status]').textContent = failureMessage(error);
      failed(error);
    } finally {
      lock(false);
    }
  });

  confirmCodeBtn.addEventListener('click', async () => {
    if (busy) return;
    if (!/^\d{6}$/.test(codeInput.value.trim())) {
      el('[data-code-status]').textContent = '请输入邮件中的 6 位数字验证码。';
      codeInput.focus();
      return;
    }
    lock(true);
    try {
      await request('/profile/email/confirm', { email: address(), code: codeInput.value.trim() });
      verifiedEmail = address();
      codeInput.value = '';
      el('[data-code-status]').textContent = verificationNotice({ verified: true }, address()).text;
      report('邮箱已验证。请选择现在绑定 Wiki 账号，或以后同邮箱注册自动绑定，然后提交审核。', false, 'success');
      await loadWiki();
    } catch (error) {
      el('[data-code-status]').textContent = failureMessage(error);
      failed(error);
    } finally {
      lock(false);
    }
  });

  fileInput.addEventListener('change', () => {
    const selected = fileInput.files?.[0];
    if (selected) void uploadAvatarFile(selected);
  });

  dropzone.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dropzone.dataset.dragOver = 'true';
  });
  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.dataset.dragOver = 'true';
  });
  dropzone.addEventListener('dragleave', (event) => {
    if (event.relatedTarget instanceof Node && dropzone.contains(event.relatedTarget)) return;
    dropzone.dataset.dragOver = 'false';
  });
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.dataset.dragOver = 'false';
    const selected = event.dataTransfer?.files?.[0];
    if (selected) void uploadAvatarFile(selected);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    if (verifiedEmail !== address()) {
      report('请先输入邮箱验证码完成验证。', true);
      return;
    }
    if (!nameInput.reportValidity() || !emailInput.reportValidity()) return;
    if (wantsBinding() && !wikiUserId) {
      report('请先登录并刷新账号，或选择“以后再绑定”。', true);
      return;
    }
    if (wantsBinding() && existingWikiUserId && wikiUserId !== existingWikiUserId) {
      report('此份贡献已有账号绑定，不会替换。请选“以后再绑定”保留原账号，或联系管理员核对。', true);
      return;
    }
    lock(true);
    showLoading('正在提交资料…');
    try {
      const result = await request('/profile', {
        name: nameInput.value.trim(),
        email: address(),
        avatarId,
        publicMessage: publicMessageInput.value.trim(),
        version,
        ...(wantsBinding() ? { wikiUserId } : {}),
      });
      version = result.version;
      dirty = false;
      savedSnapshot = {
        name: nameInput.value.trim(),
        email: address(),
        publicMessage: publicMessageInput.value.trim(),
        avatarId,
        bindNow: wantsBinding(),
      };
      cancelEditBtn.hidden = false;
      showDone('pending');
    } catch (error) {
      if (isStaleVersion(error)) {
        report('资料已在别处更新。请先复制未提交内容，再点击“重新读取”核对最新资料；本次输入仍保留。', true);
      } else {
        failed(error);
      }
    } finally {
      lock(false);
    }
  });

  el('[data-profile-edit]').addEventListener('click', () => {
    setViewState('form');
    cancelEditBtn.hidden = !lastProfileState;
    update();
    report('修改后需重新提交审核，审核期间保留你当前的公开资料。', false, 'info');
  });

  cancelEditBtn.addEventListener('click', () => {
    if (!lastProfileState) return;
    if (savedSnapshot) {
      nameInput.value = savedSnapshot.name;
      emailInput.value = savedSnapshot.email;
      publicMessageInput.value = savedSnapshot.publicMessage;
      const avatarChanged = avatarId !== savedSnapshot.avatarId;
      avatarId = savedSnapshot.avatarId;
      el<HTMLInputElement>('[name=binding][value=now]').checked = savedSnapshot.bindNow;
      el<HTMLInputElement>('[name=binding][value=later]').checked = !savedSnapshot.bindNow;
      if (avatarChanged) {
        if (avatarId) {
          void previewAvatar(avatarId);
        } else if (objectURL) {
          URL.revokeObjectURL(objectURL);
          objectURL = '';
        }
      }
    }
    dirty = false;
    reloadConfirm.hidden = true;
    showDone(lastProfileState.status, lastProfileState.reason);
  });

  for (const button of page.querySelectorAll<HTMLButtonElement>('[data-profile-retry]')) {
    button.addEventListener('click', () => {
      if (dirty && page.dataset.viewState === 'form') {
        reloadConfirm.hidden = false;
        maybe<HTMLButtonElement>('[data-reload-confirm-yes]')?.focus();
        return;
      }
      void load();
    });
  }

  el('[data-reload-confirm-yes]').addEventListener('click', () => {
    reloadConfirm.hidden = true;
    void load();
  });

  el('[data-reload-confirm-no]').addEventListener('click', () => {
    reloadConfirm.hidden = true;
  });

  reissueForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !reissueForm.reportValidity()) return;
    lock(true);
    try {
      const result = await request(
        '/profile/reissue',
        { afdianAccount: el<HTMLInputElement>('[name=afdianAccount]').value.trim() },
        false,
        false,
      );
      el('[data-reissue-status]').textContent = result.message;
    } catch (error) {
      el('[data-reissue-status]').textContent = failureMessage(error);
    } finally {
      lock(false);
    }
  });

  window.addEventListener('beforeunload', (event) => {
    if (dirty) event.preventDefault();
  });

  window.setInterval(syncResendLabel, 1000);

  if (verifying) {
    setViewState('verify');
    clearStatus();
    const button = el<HTMLButtonElement>('[data-email-confirm]');
    button.addEventListener('click', async () => {
      if (busy) return;
      lock(true);
      try {
        await request('/email/verify', {});
        button.hidden = true;
        report('邮箱已验证。请回到原专属资料链接继续提交审核。', false, 'success');
      } catch (error) {
        failed(error);
      } finally {
        lock(false);
      }
    });
  } else {
    void load();
  }
}
