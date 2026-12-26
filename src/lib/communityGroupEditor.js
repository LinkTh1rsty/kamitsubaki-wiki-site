import { communityGroupCard, formatCommunityGroupLocation } from './communityGroupCard.js';
import { communityGroupsApi } from './communityGroups/client.mjs';
import { communityGroupRegionNames, communityGroupsCopy } from './communityGroupsCopy.mjs';
import { createCommunityLocationPicker } from './communityLocationPicker.js';
import {
  GROUP_COUNTRIES,
  GROUP_LOCALES,
  GROUP_PLATFORMS,
  GROUP_SCOPES,
  GROUP_TAGS,
  GROUP_TAG_LIMIT,
  groupPlatformLabel,
  groupSubdivisionCode,
  isGroupCountry,
  isGroupSubdivision,
  normalizeGroupTag,
  validateCommunityGroup,
  validateGroupCredentials,
} from './communityGroupsSchema.mjs';
import {
  isAutoQqGroupAvatarUrl,
  isValidQqGroupCode,
  parseGroupShareText,
  qqGroupAvatarUrl,
  resolveGroupAvatarUrl,
} from './communityGroupsShare.mjs';
import { hideContributionReceipt, showContributionReceipt } from './submissionReceipt.mjs';
import { refreshAuth, state } from '../scripts/accountStore.js';

export function initCommunityGroupEditor(root) {
  const locale = root.dataset.locale || 'zh';
  const groupsApi = communityGroupsApi(root.dataset.groupsApiBase);
  const c = communityGroupsCopy(locale);
  const get = selector => root.querySelector(selector);
  const form = get('[data-group-editor-form]');
  const field = name => form.elements.namedItem(name);
  const note = get('[data-group-editor-status]');
  const footerNote = get('[data-group-editor-footer-status]');
  const preview = get('[data-group-preview]');
  const signIn = get('[data-group-sign-in]');
  const quickInput = get('[data-group-quick-input]');
  const quickParseBtn = get('[data-group-quick-parse]');
  const quickStatus = get('[data-group-quick-status]');
  const avatarThumb = get('[data-group-avatar-thumb]');
  const avatarUseQqBtn = get('[data-group-avatar-qq]');
  const avatarHint = get('[data-group-avatar-hint]');
  const codeHint = get('[data-group-code-hint]');
  const inviteHint = get('[data-group-invite-hint]');
  const inviteExemptWrap = get('[data-group-invite-exempt-wrap]');
  const inviteRequiredStar = get('[data-invite-required-star]');
  const locationPrefillHint = get('[data-group-location-prefill]');
  const targetSelectedBox = get('[data-group-target-selected]');
  const targetSelectedName = get('[data-group-target-selected-name]');
  const targetSelectedSub = get('[data-group-target-selected-sub]');
  const targetChangeBtn = get('[data-group-target-change]');
  const targetSearchWrap = get('[data-group-target-search-wrap]');
  const targetSearchInput = get('[data-group-target-search]');
  const targetResultsBox = get('[data-group-target-results]');
  const customTagInput = get('[data-group-custom-tag-input]');
  const customTagAddBtn = get('[data-group-custom-tag-add]');
  const customTagError = get('[data-group-custom-tag-error]');
  const customTagList = get('[data-group-custom-tag-list]');
  const tags = [...form.querySelectorAll('input[name="tags"]')];
  const actions = {
    save: get('[data-group-save]'), submit: get('[data-group-submit]'), withdraw: get('[data-group-withdraw]'),
  };
  const texts = ['name', 'summary', 'joinPrompt'];
  const limits = {name: 60, summary: 140, joinPrompt: 140};
  const publicFields = [...texts, 'platform', 'groupCode', 'inviteUrl', 'sourceLocale', 'joinMode', 'avatarUrl', 'scope', 'sizeTier'];
  const params = new URL(location.href).searchParams;
  let revisionId = params.get('revision') || '';
  const linkedGroup = params.get('group') || '';
  let record, owner, ready = false, busy = false, resolving = false, epoch = 0, relatedEntities = [], paintTimer;
  let customTags = [];
  let selectedTargetMeta = null;
  let targetSearchTimer = null;
  let targetSearchController = null;
  let lastAutoName = '';
  let lastAutoSummary = '';
  let pendingIdempotencyAction = '';
  let pendingIdempotencyKey = '';
  const regionName = communityGroupRegionNames(locale);
  const picker = createCommunityLocationPicker(form, {
    locale,
    apiBase: root.dataset.catalogApi,
    copy: JSON.parse(root.dataset.locationCopy),
    fallbackCountries: GROUP_COUNTRIES,
    countryFilter: isGroupCountry,
    countryLabel: row => regionName(row.code),
  });
  const key = () => 'community-group-editor:v1:' + (owner || 'guest') + ':' + (revisionId || linkedGroup || 'new');

  signIn.href += '?returnTo=' + encodeURIComponent(location.href);

  function selectedTags() {
    const preset = [...form.querySelectorAll('[name="tags"]:checked')].map(node => node.value);
    const seen = new Set(preset.map(tag => tag.toLowerCase()));
    const combined = [...preset];
    for (const tag of customTags) {
      const k = tag.toLowerCase();
      if (!seen.has(k) && combined.length < GROUP_TAG_LIMIT) {
        seen.add(k);
        combined.push(tag);
      }
    }
    return combined;
  }

  function renderCustomTagChips() {
    if (!customTagList) return;
    customTagList.replaceChildren(...customTags.map(tag => {
      const chip = document.createElement('span');
      chip.className = 'group-custom-tag-chip';
      chip.append(document.createTextNode(tag));
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = '×';
      removeBtn.setAttribute('aria-label', `${c.removeTag} ${tag}`);
      removeBtn.onclick = () => {
        customTags = customTags.filter(item => item !== tag);
        if (customTagError) customTagError.textContent = '';
        resetPendingIdempotency();
        reflect();
        storeDraft();
      };
      chip.append(removeBtn);
      return chip;
    }));
  }

  function addCustomTag(rawValue) {
    if (customTagError) customTagError.textContent = '';
    const cleaned = normalizeGroupTag(rawValue);
    if (!cleaned) {
      if (customTagError) customTagError.textContent = c.errCustomTag;
      return;
    }
    const presetMatch = GROUP_TAGS.find(preset =>
      preset === cleaned.toLowerCase() || (c[preset] && c[preset].toLowerCase() === cleaned.toLowerCase()),
    );
    const current = selectedTags();
    if (presetMatch) {
      const checkbox = tags.find(node => node.value === presetMatch);
      if (checkbox && !checkbox.checked) {
        if (current.length >= GROUP_TAG_LIMIT) {
          if (customTagError) customTagError.textContent = c.errCustomTag;
          return;
        }
        checkbox.checked = true;
      }
      if (customTagInput) customTagInput.value = '';
      resetPendingIdempotency();
      reflect();
      storeDraft();
      return;
    }
    if (current.length >= GROUP_TAG_LIMIT || current.some(item => item.toLowerCase() === cleaned.toLowerCase())) {
      if (customTagError) customTagError.textContent = c.errCustomTag;
      return;
    }
    customTags = [...customTags, cleaned];
    if (customTagInput) customTagInput.value = '';
    resetPendingIdempotency();
    reflect();
    storeDraft();
  }

  function payload() {
    const geography = picker.read();
    return {...Object.fromEntries(publicFields.map(name => [name, field(name).value])),
      ...geography, subdivisionCode: groupSubdivisionCode(geography.country, geography.subdivisionCode),
      relatedEntities, tags: selectedTags(),
      translations: Object.fromEntries(GROUP_LOCALES.map(language => [
        language, Object.fromEntries(texts.map(name => [name, field('translation.' + language + '.' + name).value])),
      ]))};
  }

  function draft() {
    return {payload: payload(), submissionKind: field('submissionKind').value, groupId: field('groupId').value,
      inviteUrlExempt: Boolean(field('inviteUrlExempt')?.checked),
      consentConfirmed: field('consentConfirmed').checked, version: record?.version || 0};
  }

  function friendlyFieldError(errorField, platform) {
    if (errorField === 'groupCode' && platform === 'qq') return c.errQqCode;
    if (errorField === 'inviteUrlRequired') return c.errInviteRequired;
    if (errorField === 'inviteUrl') return platform === 'qq' ? c.errQqInvite : c.errInvite;
    if (errorField === 'name') return c.errName;
    if (errorField === 'summary') return c.errSummary;
    if (errorField === 'tags') return c.errCustomTag;
    if (['country', 'subdivisionCode', 'subdivision', 'city', 'cityId'].includes(errorField)) return c.errLocation;
    if (errorField === 'avatarUrl') return c.errAvatar;
    return (c[errorField] || c.platform) + ' · ' + c.malformed;
  }

  function syncAutoQqAvatar() {
    const platform = field('platform').value;
    const code = field('groupCode').value.trim();
    const avatarField = field('avatarUrl');
    const current = avatarField.value.trim();
    if (platform === 'qq' && isValidQqGroupCode(code)) {
      if (!current || isAutoQqGroupAvatarUrl(current)) {
        avatarField.value = qqGroupAvatarUrl(code, 640);
      }
    } else if (isAutoQqGroupAvatarUrl(current)) {
      avatarField.value = '';
    }
  }

  function updateAvatarPreview(input) {
    if (!avatarThumb) return;
    const resolved = resolveGroupAvatarUrl(input);
    const letter = [...(input.name?.trim() || '群')][0] || '群';
    avatarThumb.replaceChildren();
    const fallback = document.createElement('span');
    fallback.textContent = letter;
    avatarThumb.append(fallback);
    if (resolved) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      img.src = resolved;
      avatarThumb.append(img);
    }
    if (avatarUseQqBtn) {
      const canReset = input.platform === 'qq' && isValidQqGroupCode(input.groupCode)
        && input.avatarUrl.trim() !== qqGroupAvatarUrl(input.groupCode, 640);
      avatarUseQqBtn.hidden = !canReset;
    }
    if (avatarHint) {
      avatarHint.hidden = input.platform !== 'qq';
    }
  }

  function updateCharCounts() {
    for (const [name, max] of Object.entries(limits)) {
      const counter = get(`[data-char-count="${name}"]`);
      if (!counter) continue;
      const len = [...(field(name)?.value || '')].length;
      counter.textContent = `${len}/${max}`;
      counter.dataset.nearLimit = String(len >= Math.floor(max * 0.85));
    }
  }

  function updateChecklist(input, archived) {
    const checklist = get('[data-group-checklist]');
    if (!checklist) return;
    checklist.hidden = archived;
    if (archived) return;
    let credentialsOk = false;
    try {
      validateGroupCredentials(input.platform, input.groupCode, input.inviteUrl);
      const qqNeedsInvite = input.platform === 'qq' && !input.inviteUrl.trim() && !field('inviteUrlExempt')?.checked;
      credentialsOk = !qqNeedsInvite;
    } catch {}
    const detailsOk = Boolean(input.name.trim() && input.summary.trim());
    let locationOk = input.scope === 'online';
    if (input.scope === 'country') locationOk = isGroupCountry(input.country);
    else if (input.scope === 'subdivision') locationOk = isGroupCountry(input.country) && isGroupSubdivision(input.subdivisionCode, input.country);
    else if (input.scope === 'city') {
      locationOk = isGroupCountry(input.country) && Boolean(input.city.trim())
        && (input.locationPrecision === 'manual' || Boolean(input.cityId.trim()));
    }
    const proofOk = Boolean(
      field('consentConfirmed').checked
      && (field('reviewContact').value.trim() || record?.submittedAt)
      && (field('ownershipProof').value.trim() || record?.submittedAt),
    );
    const states = {credentials: credentialsOk, details: detailsOk, location: locationOk, proof: proofOk};
    for (const [item, done] of Object.entries(states)) {
      const li = checklist.querySelector(`[data-check-item="${item}"]`);
      if (!li) continue;
      li.dataset.done = String(done);
      const badge = li.querySelector('span');
      if (badge) badge.textContent = done ? '✓' : '·';
    }
  }

  function setQuickStatus(message, tone = '') {
    if (!quickStatus) return;
    quickStatus.textContent = message || '';
    if (tone) quickStatus.dataset.tone = tone;
    else delete quickStatus.dataset.tone;
  }

  function fieldDisplayName(keyName) {
    return ({
      platform: c.platform,
      name: c.name,
      groupCode: c.groupCode,
      inviteUrl: c.inviteUrl,
      avatarUrl: c.avatarUrl,
      summary: c.summary,
    })[keyName] || keyName;
  }

  function applyParsedResult(parsed) {
    const applied = [];
    if (parsed.platform && GROUP_PLATFORMS.includes(parsed.platform)) {
      field('platform').value = parsed.platform;
      applied.push('platform');
    }
    if (parsed.inviteUrl) {
      field('inviteUrl').value = parsed.inviteUrl;
      applied.push('inviteUrl');
    }
    if (parsed.groupCode) {
      field('groupCode').value = parsed.groupCode;
      applied.push('groupCode');
    }
    if (parsed.name) {
      const currentName = field('name').value.trim();
      if (!currentName || currentName === lastAutoName) {
        field('name').value = parsed.name;
        lastAutoName = parsed.name;
        applied.push('name');
      }
    }
    if (parsed.summary) {
      const currentSummary = field('summary').value.trim();
      if (!currentSummary || currentSummary === lastAutoSummary) {
        field('summary').value = parsed.summary;
        lastAutoSummary = parsed.summary;
        applied.push('summary');
      }
    }
    syncAutoQqAvatar();
    if (parsed.avatarUrl && (!field('avatarUrl').value.trim() || isAutoQqGroupAvatarUrl(field('avatarUrl').value))) {
      field('avatarUrl').value = parsed.avatarUrl;
      applied.push('avatarUrl');
    }
    return [...new Set(applied)];
  }

  async function runQuickParse(rawSource) {
    const raw = String(rawSource ?? quickInput?.value ?? '').trim();
    if (!raw) {
      setQuickStatus(c.quickFillEmpty, 'warn');
      return;
    }
    const localParsed = parseGroupShareText(raw);
    const localApplied = applyParsedResult(localParsed);
    reflect();
    storeDraft();

    if (!localParsed.needsRemoteResolve) {
      if (localApplied.length) {
        const labels = localApplied.map(fieldDisplayName).join('、');
        setQuickStatus(c.quickFillSuccess.replace('{fields}', labels), 'ok');
      } else {
        setQuickStatus(c.quickFillEmpty, 'warn');
      }
      return;
    }

    if (!owner) {
      setQuickStatus(c.quickFillNeedSignIn, 'warn');
      return;
    }

    const token = epoch;
    resolving = true;
    if (quickParseBtn) quickParseBtn.disabled = true;
    setQuickStatus(c.quickFillResolving, '');
    try {
      const remote = await api('/resolve-qq', {text: raw});
      if (token !== epoch) return;
      const remoteApplied = applyParsedResult(remote);
      const merged = [...new Set([...localApplied, ...remoteApplied])];
      reflect();
      storeDraft();
      if (remote.groupCode) {
        const labels = merged.map(fieldDisplayName).join('、');
        setQuickStatus(c.quickFillSuccess.replace('{fields}', labels), 'ok');
      } else {
        setQuickStatus(c.quickFillNeedCode, 'warn');
        field('groupCode')?.focus();
      }
    } catch {
      if (token !== epoch) return;
      setQuickStatus(c.quickFillNeedCode, 'warn');
    } finally {
      if (token === epoch) {
        resolving = false;
        if (quickParseBtn) quickParseBtn.disabled = !ready || busy;
      }
    }
  }

  async function fill(input) {
    const values = input.payload || {};
    form.reset();
    lastAutoName = '';
    lastAutoSummary = '';
    for (const name of publicFields) if (values[name] != null) field(name).value = values[name];
    for (const language of GROUP_LOCALES) for (const name of texts) {
      field('translation.' + language + '.' + name).value = values.translations?.[language]?.[name] || '';
    }
    const incomingTags = Array.isArray(values.tags) ? values.tags : [];
    for (const tag of form.querySelectorAll('[name="tags"]')) tag.checked = incomingTags.includes(tag.value);
    customTags = incomingTags.filter(tag => typeof tag === 'string' && !GROUP_TAGS.includes(tag)).slice(0, GROUP_TAG_LIMIT);
    if (customTagError) customTagError.textContent = '';
    relatedEntities = values.relatedEntities || [];
    field('submissionKind').value = input.submissionKind || 'create';
    field('groupId').value = input.groupId || '';
    if (field('inviteUrlExempt')) {
      field('inviteUrlExempt').checked = typeof input.inviteUrlExempt === 'boolean'
        ? input.inviteUrlExempt
        : Boolean(values.platform === 'qq' && values.groupCode && !values.inviteUrl);
    }
    field('consentConfirmed').checked = Boolean(input.consentConfirmed);
    if (input.groupId && values.name) {
      selectedTargetMeta = {
        id: input.groupId,
        name: values.name,
        platform: values.platform || 'qq',
        groupCode: values.groupCode || '',
        location: formatCommunityGroupLocation(values, locale),
      };
    } else if (!input.groupId) {
      selectedTargetMeta = null;
    }
    syncAutoQqAvatar();
    await picker.set(values);
    reflect();
  }

  function initialPrefillFromQuery() {
    const prefill = {};
    const qPlatform = params.get('platform') || '';
    if (GROUP_PLATFORMS.includes(qPlatform)) prefill.platform = qPlatform;
    const qScope = params.get('scope') || '';
    const qCountry = (params.get('country') || '').toUpperCase();
    const qSubdivision = (params.get('subdivision') || '').toUpperCase();
    if (qScope === 'online') {
      prefill.scope = 'online';
    } else if (isGroupCountry(qCountry)) {
      prefill.country = qCountry;
      if (isGroupSubdivision(qSubdivision, qCountry)) {
        prefill.scope = 'subdivision';
        prefill.subdivisionCode = qSubdivision;
      } else if (GROUP_SCOPES.includes(qScope) && qScope !== 'online') {
        prefill.scope = qScope;
      } else {
        prefill.scope = 'country';
      }
    }
    return Object.keys(prefill).length ? prefill : null;
  }

  function reflect() {
    const kind = field('submissionKind').value;
    const scope = field('scope').value;
    const archived = kind === 'archive';
    const submitted = record?.status === 'submitted';
    const editable = (!revisionId || Boolean(record && ['draft', 'changes', 'withdrawn'].includes(record.status)));
    const locked = !ready || busy || !editable;
    const primary = get('[data-editor-fields]');
    primary.disabled = locked;
    picker.setDisabled(locked || archived || scope === 'online');
    if (record?.submittedAt) {
      field('submissionKind').disabled = true;
      field('groupId').readOnly = true;
    } else {
      field('submissionKind').disabled = false;
      field('groupId').readOnly = false;
    }
    for (const control of root.querySelectorAll('[data-group-public-section], [data-group-platform-fields]')) control.hidden = archived;
    get('[data-group-target]').hidden = kind === 'create';
    get('[data-group-location]').hidden = scope === 'online';
    get('[data-group-subdivision-fields]').hidden = scope === 'country';
    get('[data-group-city-fields]').hidden = scope !== 'city';
    get('[data-location-status]').hidden = scope === 'country' || scope === 'online';
    actions.save.disabled = actions.submit.disabled = locked || !owner;
    actions.withdraw.hidden = !submitted;
    actions.withdraw.disabled = !submitted || busy || !owner;
    if (quickParseBtn) quickParseBtn.disabled = locked || resolving;
    signIn.hidden = !ready || Boolean(owner);
    get('[data-group-editor-auth]').textContent = signIn.hidden ? '' : c.login;
    const reviewHref = `/${locale}/contribute/review/` + (record?.submittedAt ? '?kind=groups&id=' + encodeURIComponent(record.id) : '?kind=groups');
    get('[data-group-editor-review]').href = reviewHref;
    if (record?.id && ['submitted', 'changes', 'approved', 'rejected'].includes(record.status)) {
      const needsFix = record.status === 'changes' || record.status === 'rejected';
      const latestNote = record.reviewNote || record.events?.at?.(-1)?.note || '';
      showContributionReceipt(root, {
        id: record.id,
        title: needsFix ? c.changesReceiptTitle : c.submittedReceiptTitle,
        state: latestNote || (needsFix ? c.changesReceiptHint : c.submittedReceiptHint),
        href: reviewHref,
        linkLabel: c.openTimeline,
        secondaryHref: `/${locale}/account/?type=groups#creator`,
        secondaryLabel: c.creatorCenter,
        tone: needsFix ? 'warning' : 'success',
      });
    } else {
      hideContributionReceipt(root);
    }

    const input = payload();
    for (const tag of tags) tag.disabled = !tag.checked && input.tags.length >= GROUP_TAG_LIMIT;
    renderCustomTagChips();
    const tagLimitReached = input.tags.length >= GROUP_TAG_LIMIT;
    if (customTagInput) customTagInput.disabled = locked || tagLimitReached;
    if (customTagAddBtn) customTagAddBtn.disabled = locked || tagLimitReached;
    if (targetSelectedBox && targetSearchWrap) {
      const hasTarget = Boolean(field('groupId').value.trim() && selectedTargetMeta);
      targetSelectedBox.hidden = !hasTarget;
      targetSearchWrap.hidden = hasTarget;
      if (hasTarget) {
        if (targetSelectedName) targetSelectedName.textContent = selectedTargetMeta.name || selectedTargetMeta.id;
        if (targetSelectedSub) {
          targetSelectedSub.textContent = [
            groupPlatformLabel(selectedTargetMeta.platform, c.other),
            selectedTargetMeta.groupCode,
            selectedTargetMeta.location,
          ].filter(Boolean).join(' · ');
        }
      }
      if (targetChangeBtn) targetChangeBtn.hidden = Boolean(record?.submittedAt);
    }
    let warning = '';
    for (const name of ['groupCode', 'inviteUrl']) field(name).removeAttribute('aria-invalid');
    if (['discord', 'line'].includes(input.platform)) {
      field('groupCode').disabled = true;
      input.groupCode = '';
    } else field('groupCode').disabled = false;

    if (codeHint) {
      codeHint.textContent = input.platform === 'qq'
        ? c.codeHintQq
        : input.platform === 'telegram'
          ? c.codeHintTelegram
          : ['discord', 'line'].includes(input.platform)
            ? c.codeHintDisabled
            : '';
    }
    const isQq = input.platform === 'qq';
    const inviteExempt = Boolean(isQq && field('inviteUrlExempt')?.checked);
    if (inviteExemptWrap) inviteExemptWrap.hidden = !isQq;
    if (inviteRequiredStar) inviteRequiredStar.hidden = inviteExempt;
    if (inviteHint) {
      inviteHint.textContent = isQq ? (inviteExempt ? c.inviteOptionalQq : c.inviteRequiredQq) : c.inviteRequiredOther;
    }

    if (!archived && (input.groupCode || input.inviteUrl)) {
      try { validateGroupCredentials(input.platform, input.groupCode, input.inviteUrl); }
      catch (error) {
        warning = friendlyFieldError(error.field, input.platform);
        field(error.field)?.setAttribute('aria-invalid', 'true');
      }
    }
    get('[data-group-credentials]').textContent = warning;
    updateCharCounts();
    updateAvatarPreview(input);
    updateChecklist(input, archived);

    const previewLabels = picker.readLabels?.() || {};
    const previewInput = {
      ...input,
      subdivision: previewLabels.subdivision || input.subdivision,
      city: previewLabels.city || input.city,
    };
    if (scope === 'online') Object.assign(previewInput, {city: '', subdivision: '', country: ''});
    if (scope === 'country') Object.assign(previewInput, {city: '', subdivision: ''});
    if (scope === 'subdivision') previewInput.city = '';
    clearTimeout(paintTimer);
    paintTimer = setTimeout(() => preview.replaceChildren(communityGroupCard(previewInput, {locale, preview: true})), 80);
  }

  function storeDraft() {
    if (!ready || busy || (revisionId && (!record || !['draft', 'changes', 'withdrawn'].includes(record.status)))) return;
    // Local autosave covers the public form. Verification data stays in the private account draft.
    try { localStorage.setItem(key(), JSON.stringify(draft())); } catch {}
  }

  function setStatus(message, tone = '') {
    const text = message || '';
    for (const el of [note, footerNote]) {
      if (!el) continue;
      el.textContent = text;
      if (tone && text) el.dataset.tone = tone;
      else delete el.dataset.tone;
    }
  }

  function resetPendingIdempotency() {
    pendingIdempotencyAction = '';
    pendingIdempotencyKey = '';
  }

  function idempotencyKeyFor(action) {
    if (revisionId || !['save', 'submit'].includes(action)) return '';
    if (pendingIdempotencyKey && pendingIdempotencyAction === action) return pendingIdempotencyKey;
    pendingIdempotencyAction = action;
    pendingIdempotencyKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `cg-${crypto.randomUUID()}`
      : `cg-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    return pendingIdempotencyKey;
  }

  async function api(path, body, auth = true, extraHeaders = {}) {
    const token = epoch;
    const headers = {Accept: 'application/json', ...extraHeaders};
    if (body) headers['content-type'] = 'application/json';
    if (auth && owner) headers['x-community-group-account'] = owner;
    const response = await fetch(groupsApi + path, {headers, credentials: auth ? 'include' : 'omit',
      signal: AbortSignal.timeout(15000), ...(body ? {method: 'POST', body: JSON.stringify(body)} : {})});
    if (token !== epoch || auth && owner !== (state.viewer?.userId || '')) throw Error('account_changed');
    const result = await response.json();
    if (token !== epoch) throw Error('account_changed');
    if (!response.ok) {
      const err = Object.assign(Error(result.error?.code || 'groups_unavailable'), result.error);
      err.httpStatus = response.status;
      err.serverMessage = typeof result.error?.message === 'string' ? result.error.message : '';
      throw err;
    }
    return result;
  }

  function displayError(error) {
    if (error.field) {
      const target = field(error.field === 'subdivision' ? 'subdivisionCode' : error.field);
      if (target && target instanceof HTMLElement) {
        target.setAttribute('aria-invalid', 'true');
        target.focus();
      }
      setStatus(friendlyFieldError(error.field, field('platform')?.value || 'qq'), 'error');
      return;
    }
    const code = error.code || error.message;
    const mapped = ({
      evidence_required: c.evidence,
      version_conflict: c.conflict,
      duplicate_group: c.duplicate,
      duplicate_pending: c.duplicatePending,
      idempotency_conflict: c.idempotencyConflict,
      submissions_paused: error.serverMessage || c.submissionsPaused,
      unauthorized: c.login,
      rate_limited: c.reviewRateLimited,
    })[code] || c.error;
    setStatus(mapped, 'error');
    const visibleTarget = footerNote || note;
    if (visibleTarget && typeof visibleTarget.scrollIntoView === 'function') {
      visibleTarget.scrollIntoView({behavior: 'smooth', block: footerNote ? 'nearest' : 'center'});
    }
    if (!footerNote && note && typeof note.focus === 'function') {
      note.focus({preventScroll: true});
    }
  }

  async function loadGroup(id) {
    const group = await api('/items/' + encodeURIComponent(id), null, false);
    await fill({payload: group, submissionKind: field('submissionKind').value === 'archive' ? 'archive' : 'update', groupId: id});
  }

  async function start() {
    const token = ++epoch;
    ready = false;
    record = null;
    resetPendingIdempotency();
    setStatus(c.loading);
    reflect();
    await refreshAuth();
    if (token !== epoch) return;
    owner = state.viewer?.userId || '';
    try {
      await picker.ready;
      if (token !== epoch) return;
      let local;
      try { local = JSON.parse(localStorage.getItem(key())); } catch {}
      if (revisionId && owner) record = await api('/submissions/' + encodeURIComponent(revisionId));
      if (token !== epoch) return;
      if (local && (!record && !revisionId || record?.version === local.version && ['draft', 'changes', 'withdrawn'].includes(record?.status))) {
        await fill(local);
      } else if (record) {
        await fill(record);
      } else if (linkedGroup && !revisionId) {
        await loadGroup(linkedGroup);
      } else {
        const prefill = initialPrefillFromQuery();
        await fill(prefill ? {payload: prefill} : {});
        if (prefill && (prefill.country || prefill.scope === 'online') && locationPrefillHint) {
          locationPrefillHint.textContent = c.prefilledLocation;
          locationPrefillHint.hidden = false;
        }
      }
      if (token === epoch) setStatus('');
    } catch (error) { if (token === epoch) displayError(error); }
    finally { if (token === epoch) { ready = true; reflect(); } }
  }

  async function persist(action) {
    if (busy || !owner || action !== 'withdraw' && !ready) return;
    const token = epoch;
    const local = draft();
    const oldKey = key();
    const {submissionKind, groupId, consentConfirmed, inviteUrlExempt} = local;
    if (action === 'submit' && submissionKind !== 'create' && !groupId.trim()) {
      displayError({field: 'target'});
      (targetSearchInput || field('groupId'))?.focus();
      return;
    }
    if (['discord', 'line'].includes(local.payload.platform)) local.payload.groupCode = '';
    if (action === 'submit' && submissionKind !== 'archive') {
      if (local.payload.platform === 'qq' && !local.payload.inviteUrl.trim() && !inviteUrlExempt) {
        displayError({field: 'inviteUrlRequired'});
        field('inviteUrl')?.setAttribute('aria-invalid', 'true');
        field('inviteUrl')?.focus();
        return;
      }
      try { local.payload = validateCommunityGroup(local.payload); }
      catch (error) { displayError(error); return; }
    }
    if (action === 'submit' && !record?.submittedAt) {
      if (!field('reviewContact').value.trim()) {
        setStatus(c.evidence, 'error');
        field('reviewContact')?.focus();
        return;
      }
      if (!field('ownershipProof').value.trim()) {
        setStatus(c.evidence, 'error');
        field('ownershipProof')?.focus();
        return;
      }
      if (!consentConfirmed) {
        setStatus(c.evidence, 'error');
        field('consentConfirmed')?.focus();
        return;
      }
    }
    const body = {action, id: revisionId || undefined, version: record?.version,
      payload: local.payload, submissionKind, groupId, consentConfirmed,
      reviewContact: field('reviewContact').value, ownershipProof: field('ownershipProof').value};
    const idempotencyKey = idempotencyKeyFor(action);
    busy = true;
    setStatus(c.loading);
    reflect();
    try {
      record = await api('/submissions', body, true, idempotencyKey ? {'Idempotency-Key': idempotencyKey} : {});
      resetPendingIdempotency();
      revisionId = record.id;
      const url = new URL(location.href);
      url.searchParams.set('revision', revisionId);
      url.searchParams.delete('group');
      history.replaceState(history.state, '', url);
      try { localStorage.removeItem(oldKey); } catch {}
      field('reviewContact').value = '';
      field('ownershipProof').value = '';
      setStatus({save: c.saved, submit: c.submitted, withdraw: c.withdrawn}[action], 'ok');
      if (action === 'submit' && record?.id) {
        showContributionReceipt(root, {
          id: record.id,
          title: c.submittedReceiptTitle,
          state: c.submittedReceiptHint,
          href: `/${locale}/contribute/review/?kind=groups&id=${encodeURIComponent(record.id)}`,
          linkLabel: c.openTimeline,
          secondaryHref: `/${locale}/account/?type=groups#creator`,
          secondaryLabel: c.creatorCenter,
          tone: 'success',
          scroll: true,
        });
      }
    } catch (error) {
      if (error?.httpStatus >= 400 && error?.httpStatus < 500 && error?.httpStatus !== 408 && error?.httpStatus !== 429) {
        resetPendingIdempotency();
      }
      if (token === epoch) displayError(error);
    }
    finally {
      if (token === epoch) { busy = false; reflect(); }
    }
  }

  form.addEventListener('input', event => {
    resetPendingIdempotency();
    const targetName = event.target?.name;
    if (targetName === 'groupCode' || targetName === 'platform') {
      syncAutoQqAvatar();
    }
    reflect();
    storeDraft();
  });
  form.addEventListener('community-location-change', () => { resetPendingIdempotency(); reflect(); storeDraft(); });
  form.addEventListener('submit', event => { event.preventDefault(); void persist('submit'); });

  if (quickParseBtn) {
    quickParseBtn.onclick = () => void runQuickParse();
  }
  if (quickInput) {
    quickInput.addEventListener('paste', event => {
      const pasted = event.clipboardData?.getData('text') || '';
      if (!pasted.trim()) return;
      setTimeout(() => void runQuickParse(quickInput.value || pasted), 0);
    });
  }
  for (const name of ['inviteUrl', 'groupCode']) {
    field(name)?.addEventListener('paste', event => {
      const pasted = event.clipboardData?.getData('text') || '';
      if (!pasted || !/[\s\n【】]/.test(pasted) || !/https?:\/\//i.test(pasted)) return;
      event.preventDefault();
      if (quickInput) quickInput.value = pasted;
      void runQuickParse(pasted);
    });
  }
  if (avatarUseQqBtn) {
    avatarUseQqBtn.onclick = () => {
      const url = qqGroupAvatarUrl(field('groupCode').value, 640);
      if (!url) return;
      field('avatarUrl').value = url;
      reflect();
      storeDraft();
    };
  }

  if (customTagAddBtn) {
    customTagAddBtn.onclick = () => addCustomTag(customTagInput?.value || '');
  }
  if (customTagInput) {
    customTagInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
        event.preventDefault();
        addCustomTag(customTagInput.value);
      }
    });
  }

  async function searchListedGroups(rawQuery) {
    if (!targetResultsBox) return;
    const q = String(rawQuery || '').trim();
    if (!q) {
      targetResultsBox.hidden = true;
      targetResultsBox.replaceChildren();
      return;
    }
    targetSearchController?.abort();
    const controller = targetSearchController = new AbortController();
    targetResultsBox.hidden = false;
    const loadingEl = document.createElement('p');
    loadingEl.className = 'group-target-empty';
    loadingEl.textContent = c.loading;
    targetResultsBox.replaceChildren(loadingEl);
    try {
      const qs = new URLSearchParams({q, limit: '8', locale});
      const response = await fetch(`${groupsApi}?${qs.toString()}`, {
        credentials: 'omit',
        headers: {Accept: 'application/json'},
        signal: controller.signal,
      });
      if (!response.ok) throw Error('search_failed');
      const data = await response.json();
      if (controller.signal.aborted) return;
      const items = Array.isArray(data.items) ? data.items : [];
      if (!items.length) {
        const emptyEl = document.createElement('p');
        emptyEl.className = 'group-target-empty';
        emptyEl.textContent = c.targetEmpty;
        targetResultsBox.replaceChildren(emptyEl);
        return;
      }
      targetResultsBox.replaceChildren(...items.map(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'group-target-result-item';
        btn.setAttribute('role', 'option');
        const title = document.createElement('strong');
        title.textContent = item.name || item.id;
        const sub = document.createElement('small');
        const loc = formatCommunityGroupLocation(item, locale);
        sub.textContent = [groupPlatformLabel(item.platform, c.other), item.groupCode, loc].filter(Boolean).join(' · ');
        btn.append(title, sub);
        btn.onclick = async () => {
          if (busy) return;
          const token = epoch;
          busy = true;
          reflect();
          try {
            await loadGroup(item.id);
            if (token === epoch) {
              targetResultsBox.hidden = true;
              if (targetSearchInput) targetSearchInput.value = '';
              setStatus('');
            }
          } catch (error) {
            if (token === epoch) displayError(error);
          } finally {
            if (token === epoch) { busy = false; reflect(); storeDraft(); }
          }
        };
        return btn;
      }));
    } catch {
      if (controller.signal.aborted) return;
      const errEl = document.createElement('p');
      errEl.className = 'group-target-empty';
      errEl.textContent = c.error;
      targetResultsBox.replaceChildren(errEl);
    }
  }

  if (targetSearchInput) {
    targetSearchInput.addEventListener('input', () => {
      clearTimeout(targetSearchTimer);
      targetSearchTimer = setTimeout(() => void searchListedGroups(targetSearchInput.value), 220);
    });
  }
  if (targetChangeBtn) {
    targetChangeBtn.onclick = () => {
      selectedTargetMeta = null;
      field('groupId').value = '';
      if (targetResultsBox) {
        targetResultsBox.hidden = true;
        targetResultsBox.replaceChildren();
      }
      reflect();
      targetSearchInput?.focus();
    };
  }

  actions.save.onclick = () => void persist('save');
  actions.withdraw.onclick = () => void persist('withdraw');
  get('[data-group-load]').onclick = async () => {
    const id = field('groupId').value.trim();
    if (!id || busy) return;
    const token = epoch;
    busy = true;
    reflect();
    try { await loadGroup(id); if (token === epoch) setStatus(''); }
    catch (error) { if (token === epoch) displayError(error); }
    finally { if (token === epoch) { busy = false; reflect(); storeDraft(); } }
  };
  window.addEventListener('kamitsubaki-account-state', () => {
    if (!ready && owner === undefined || (state.viewer?.userId || '') === owner) return;
    ready = false;
    busy = false;
    form.reset();
    relatedEntities = [];
    preview.replaceChildren();
    void picker.set({});
    void start();
  });
  void start();
}

const editor = typeof document === 'undefined' ? null : document.querySelector('[data-group-editor]');
if (editor) initCommunityGroupEditor(editor);
