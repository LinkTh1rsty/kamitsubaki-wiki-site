import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectPrivateMediaReferences,
  isPendingMediaAllowedInBuild,
} from '../src/lib/privateMediaPolicy.mjs';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

test('isPendingMediaAllowedInBuild allows PR and non-main Pages previews, and stays strict on main/local', () => {
  assert.equal(isPendingMediaAllowedInBuild({ env: {}, argv: [] }), false);
  assert.equal(isPendingMediaAllowedInBuild({ env: { GITHUB_EVENT_NAME: 'push' }, argv: [] }), false);
  assert.equal(
    isPendingMediaAllowedInBuild({ env: { CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, argv: [] }),
    false,
  );
  assert.equal(
    isPendingMediaAllowedInBuild({ env: { GITHUB_EVENT_NAME: 'pull_request' }, argv: [] }),
    true,
  );
  assert.equal(
    isPendingMediaAllowedInBuild({
      env: { CF_PAGES: '1', CF_PAGES_BRANCH: 'wiki-editor/submission-123' },
      argv: [],
    }),
    true,
  );
  assert.equal(
    isPendingMediaAllowedInBuild({ env: {}, argv: ['--allow-pending-media'] }),
    true,
  );
  assert.equal(
    isPendingMediaAllowedInBuild({
      env: { GITHUB_EVENT_NAME: 'pull_request', WIKI_STRICT_PRIVATE_MEDIA: '1' },
      argv: [],
    }),
    false,
  );
  assert.equal(
    isPendingMediaAllowedInBuild({
      env: { GITHUB_EVENT_NAME: 'pull_request' },
      argv: ['--strict-private-media'],
    }),
    false,
  );
});

test('inspectPrivateMediaReferences downgrades pending entry assets only in PR/preview mode and always blocks forbidden private URLs', () => {
  const body = `![costume](/_private/entry-assets/${HASH_A})`;
  const coverImage = `/_private/entry-assets/${HASH_B}`;

  const preview = inspectPrivateMediaReferences({
    id: 'koko',
    locale: 'zh',
    body,
    coverImage,
    allowPendingEntryMedia: true,
  });
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.warnings.length, 2);
  assert.equal(preview.pendingNotices.length, 2);

  const strict = inspectPrivateMediaReferences({
    id: 'koko',
    locale: 'zh',
    body,
    coverImage,
    allowPendingEntryMedia: false,
  });
  assert.equal(strict.errors.length, 2);
  assert.deepEqual(strict.warnings, []);
  assert.deepEqual(strict.pendingNotices, []);

  // Forbidden private API or non-entry asset references must fail even in PR/preview builds.
  const forbidden = inspectPrivateMediaReferences({
    id: 'koko',
    locale: 'zh',
    body: `![bad](/api/admin/v1/editor/entry-media/${HASH_A})`,
    coverImage: `/_private/article-assets/${HASH_B}`,
    allowPendingEntryMedia: true,
  });
  assert.equal(forbidden.errors.length, 2);
});
