import { communityGroupCard } from './communityGroupCard.js';
import { communityGroupsApi } from './communityGroups/client.mjs';
import { communityGroupsCopy } from './communityGroupsCopy.mjs';
import { createCommunityLocationPicker } from './communityLocationPicker.js';
import { GROUP_LOCALES, GROUP_TAG_LIMIT, groupSubdivisionCode, validateCommunityGroup, validateGroupCredentials } from './communityGroupsSchema.mjs';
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
  const preview = get('[data-group-preview]');
  const signIn = get('[data-group-sign-in]');
  const tags = [...form.querySelectorAll('input[name="tags"]')];
  const actions = {
    save: get('[data-group-save]'), submit: get('[data-group-submit]'), withdraw: get('[data-group-withdraw]'),
  };
  const texts = ['name', 'summary', 'joinPrompt'];
  const publicFields = [...texts, 'platform', 'groupCode', 'inviteUrl', 'sourceLocale', 'joinMode', 'avatarUrl', 'scope', 'sizeTier'];
  const params = new URL(location.href).searchParams;
  let revisionId = params.get('revision') || '';
  const linkedGroup = params.get('group') || '';
  let record, owner, ready = false, busy = false, epoch = 0, relatedEntities = [], paintTimer;
  const picker = createCommunityLocationPicker(form, {locale, apiBase: root.dataset.catalogApi,
    copy: JSON.parse(root.dataset.locationCopy)});
  const key = () => 'community-group-editor:v1:' + (owner || 'guest') + ':' + (revisionId || linkedGroup || 'new');

  signIn.href += '?returnTo=' + encodeURIComponent(location.href);
  function payload() {
    const geography = picker.read();
    return {...Object.fromEntries(publicFields.map(name => [name, field(name).value])),
      ...geography, subdivisionCode: groupSubdivisionCode(geography.country, geography.subdivisionCode),
      relatedEntities, tags: [...form.querySelectorAll('[name="tags"]:checked')].map(node => node.value),
      translations: Object.fromEntries(GROUP_LOCALES.map(language => [
        language, Object.fromEntries(texts.map(name => [name, field('translation.' + language + '.' + name).value])),
      ]))};
  }

  function draft() {
    return {payload: payload(), submissionKind: field('submissionKind').value, groupId: field('groupId').value,
      consentConfirmed: field('consentConfirmed').checked, version: record?.version || 0};
  }

  async function fill(input) {
    const values = input.payload || {};
    form.reset();
    for (const name of publicFields) if (values[name] != null) field(name).value = values[name];
    for (const language of GROUP_LOCALES) for (const name of texts) {
      field('translation.' + language + '.' + name).value = values.translations?.[language]?.[name] || '';
    }
    for (const tag of form.querySelectorAll('[name="tags"]')) tag.checked = Boolean(values.tags?.includes(tag.value));
    relatedEntities = values.relatedEntities || [];
    field('submissionKind').value = input.submissionKind || 'create';
    field('groupId').value = input.groupId || '';
    field('consentConfirmed').checked = Boolean(input.consentConfirmed);
    await picker.set(values);
    reflect();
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
    let warning = '';
    for (const name of ['groupCode', 'inviteUrl']) field(name).removeAttribute('aria-invalid');
    if (['discord', 'line'].includes(input.platform)) {
      field('groupCode').disabled = true;
      input.groupCode = '';
    } else field('groupCode').disabled = false;
    if (!archived && (input.groupCode || input.inviteUrl)) {
      try { validateGroupCredentials(input.platform, input.groupCode, input.inviteUrl); }
      catch (error) {
        warning = (c[error.field] || c.platform) + ' · ' + c.malformed;
        field(error.field)?.setAttribute('aria-invalid', 'true');
      }
    }
    get('[data-group-credentials]').textContent = warning;
    if (scope === 'online') Object.assign(input, {city: '', subdivision: '', country: ''});
    if (scope === 'country') Object.assign(input, {city: '', subdivision: ''});
    if (scope === 'subdivision') input.city = '';
    clearTimeout(paintTimer);
    paintTimer = setTimeout(() => preview.replaceChildren(communityGroupCard(input, {locale})), 100);
  }

  function storeDraft() {
    if (!ready || busy || (revisionId && (!record || !['draft', 'changes', 'withdrawn'].includes(record.status)))) return;
    // Local autosave covers the public form. Verification data stays in the private account draft.
    try { localStorage.setItem(key(), JSON.stringify(draft())); } catch {}
  }

  async function api(path, body, auth = true) {
    const token = epoch;
    const headers = {Accept: 'application/json'};
    if (body) headers['content-type'] = 'application/json';
    if (auth && owner) headers['x-community-group-account'] = owner;
    const response = await fetch(groupsApi + path, {headers, credentials: 'include',
      signal: AbortSignal.timeout(15000), ...(body ? {method: 'POST', body: JSON.stringify(body)} : {})});
    if (token !== epoch || auth && owner !== (state.viewer?.userId || '')) throw Error('account_changed');
    const result = await response.json();
    if (token !== epoch) throw Error('account_changed');
    if (!response.ok) throw Object.assign(Error(result.error?.code || 'groups_unavailable'), result.error);
    return result;
  }
  function displayError(error) {
    if (error.field) {
      const target = field(error.field === 'subdivision' ? 'subdivisionCode' : error.field);
      if (target && target instanceof HTMLElement) {
        target.setAttribute('aria-invalid', 'true');
        target.focus();
      }
      note.textContent = (c[error.field] || '') + ' · ' + c.malformed;
    } else note.textContent = ({evidence_required: c.evidence, version_conflict: c.conflict,
      duplicate_group: c.duplicate, unauthorized: c.login})[error.message] || c.error;
  }

  async function loadGroup(id) {
    const group = await api('/items/' + encodeURIComponent(id), null, false);
    await fill({payload: group, submissionKind: field('submissionKind').value === 'archive' ? 'archive' : 'update', groupId: id});
  }

  async function start() {
    const token = ++epoch;
    ready = false;
    record = null;
    note.textContent = c.loading;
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
      if (local && (!record && !revisionId || record?.version === local.version && ['draft', 'changes', 'withdrawn'].includes(record?.status))) await fill(local);
      else if (record) await fill(record);
      else if (linkedGroup && !revisionId) await loadGroup(linkedGroup);
      else await fill({});
      if (token === epoch) note.textContent = '';
    } catch (error) { if (token === epoch) displayError(error); }
    finally { if (token === epoch) { ready = true; reflect(); } }
  }

  async function persist(action) {
    if (busy || !owner || action !== 'withdraw' && !ready) return;
    const token = epoch;
    const local = draft();
    const oldKey = key();
    const {submissionKind, groupId, consentConfirmed} = local;
    if (action === 'submit' && submissionKind !== 'create' && !groupId.trim()) {
      displayError({field: 'target'});
      field('groupId').focus();
      return;
    }
    if (['discord', 'line'].includes(local.payload.platform)) local.payload.groupCode = '';
    if (action === 'submit' && submissionKind !== 'archive') {
      try { local.payload = validateCommunityGroup(local.payload); }
      catch (error) { displayError(error); return; }
    }
    const body = {action, id: revisionId || undefined, version: record?.version,
      payload: local.payload, submissionKind, groupId, consentConfirmed,
      reviewContact: field('reviewContact').value, ownershipProof: field('ownershipProof').value};
    busy = true;
    note.textContent = c.loading;
    reflect();
    try {
      record = await api('/submissions', body);
      revisionId = record.id;
      const url = new URL(location.href);
      url.searchParams.set('revision', revisionId);
      url.searchParams.delete('group');
      history.replaceState(history.state, '', url);
      try { localStorage.removeItem(oldKey); } catch {}
      field('reviewContact').value = '';
      field('ownershipProof').value = '';
      note.textContent = {save: c.saved, submit: c.submitted, withdraw: c.withdrawn}[action];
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
    } catch (error) { if (token === epoch) displayError(error); }
    finally {
      if (token === epoch) { busy = false; reflect(); }
    }
  }

  form.addEventListener('input', () => { reflect(); storeDraft(); });
  form.addEventListener('community-location-change', () => { reflect(); storeDraft(); });
  form.addEventListener('submit', event => { event.preventDefault(); void persist('submit'); });
  actions.save.onclick = () => void persist('save');
  actions.withdraw.onclick = () => void persist('withdraw');
  get('[data-group-load]').onclick = async () => {
    const id = field('groupId').value.trim();
    if (!id || busy) return;
    const token = epoch;
    busy = true;
    reflect();
    try { await loadGroup(id); if (token === epoch) note.textContent = ''; }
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
