import test from 'node:test';
import assert from 'node:assert/strict';
import {auditMigratedBodies} from '../scripts/v3/body-audit.mjs';
import {hash} from '../scripts/v3/io.mjs';

const original = '\nOld entry.\n';
const revised = '\nEntry with a source credit.\n';
const path = 'src/content/old/en.md';
const current = 'src/content/current/en.md';
const file = {path,bodyHash:hash(original)};
const amendment = {
  path,originalHash:file.bodyHash,revisedHash:hash(revised),reviewedAt:'2026-12-05',
  reason:'Attribute the adapted text.',sourceUrls:['https://example.org/source'],
};

function audit(body, amendments = []) {
  return auditMigratedBodies({
    files:[file],moves:[{from:path,to:current}],amendments,
    readText: async filePath => {
      assert.equal(filePath, current);
      return `---\nid: sample\n---\n${body}`.replaceAll('\n','\r\n');
    },
  });
}

test('the migration gate accepts only the reviewed text and the original baseline', async () => {
  assert.deepEqual(await audit(original), {preserved:1,amended:0,errors:[]});
  assert.deepEqual(await audit(revised,[amendment]), {preserved:0,amended:1,errors:[]});
  assert.match((await audit(revised)).errors[0], /Original body changed/);
  assert.match((await audit(`${revised}Unreviewed edit.`,[amendment])).errors[0], /Amended body changed/);
  assert.match((await audit(revised,[{...amendment,originalHash:hash('unrelated')}])).errors[0], /Invalid body amendment/);
  assert.match((await audit(revised,[{...amendment,sourceUrls:[]}])).errors[0], /Invalid body amendment/);
});
