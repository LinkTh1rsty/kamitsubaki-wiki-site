export const PENDING_ENTRY_MEDIA_RE = /\/_private\/entry-assets\/[a-f0-9]{64}/i;
export const FORBIDDEN_PRIVATE_MEDIA_RE =
  /\/_private\/(?:article|community)-assets\/[a-f0-9]{64}|\/api\/(?:admin\/(?:v1\/)?)?(?:editor\/(?:media|assets|entry-media)|articles\/assets|community-activities\/assets|gallery\/(?:uploads|revisions))\//i;

/**
 * Pending `/_private/entry-assets/<sha256>` placeholders are allowed to pass
 * PR verification and non-main Cloudflare Pages preview builds as warnings so
 * checks stay green and reveal any real build/link issues while the PR remains
 * locked as a Draft. Main/release pushes, production Pages deploys, and local
 * release builds strictly fail on any unapproved private media reference.
 */
export function isPendingMediaAllowedInBuild({ env = process.env, argv = process.argv } = {}) {
  if (argv.includes('--strict-private-media') || env.WIKI_STRICT_PRIVATE_MEDIA === '1') {
    return false;
  }
  if (argv.includes('--allow-pending-media') || env.WIKI_ALLOW_PENDING_MEDIA === '1') {
    return true;
  }
  if (env.GITHUB_EVENT_NAME === 'pull_request' || env.GITHUB_EVENT_NAME === 'pull_request_target') {
    return true;
  }
  if (env.CF_PAGES === '1' && Boolean(env.CF_PAGES_BRANCH) && env.CF_PAGES_BRANCH !== 'main') {
    return true;
  }
  return false;
}

export function inspectPrivateMediaReferences({
  id,
  locale,
  body = '',
  coverImage = '',
  allowPendingEntryMedia = false,
}) {
  const errors = [];
  const warnings = [];
  const pendingNotices = [];
  const prefix = `${id}/${locale}`;
  const textBody = String(body || '');
  const textCover = String(coverImage || '');

  if (FORBIDDEN_PRIVATE_MEDIA_RE.test(textBody)) {
    errors.push(`${prefix}: contains forbidden private media API or non-entry asset reference`);
  }
  if (FORBIDDEN_PRIVATE_MEDIA_RE.test(textCover)) {
    errors.push(`${prefix}: cover image uses forbidden private media API or non-entry asset reference`);
  }

  if (PENDING_ENTRY_MEDIA_RE.test(textBody)) {
    if (allowPendingEntryMedia) {
      const msg = `${prefix}: contains pending private entry media (allowed in PR/preview build; approve media in admin review before merging to main)`;
      warnings.push(msg);
      pendingNotices.push(msg);
    } else {
      errors.push(`${prefix}: contains unapproved private media reference (approve media in admin review before merging PR)`);
    }
  }
  if (PENDING_ENTRY_MEDIA_RE.test(textCover)) {
    if (allowPendingEntryMedia) {
      const msg = `${prefix}: cover image uses pending private entry media (allowed in PR/preview build; approve media in admin review before merging to main)`;
      warnings.push(msg);
      pendingNotices.push(msg);
    } else {
      errors.push(`${prefix}: cover image uses unapproved private media reference (approve media in admin review before merging PR)`);
    }
  }

  return { errors, warnings, pendingNotices };
}
