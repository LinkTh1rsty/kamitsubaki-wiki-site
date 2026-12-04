import {hash,parseDocument} from './io.mjs';

export function migratedBody(text) {
  const body = parseDocument(text).body.replaceAll('\r\n','\n');
  const marker = body.indexOf('\n\n<!-- V3 RESEARCH SUPPLEMENT');
  return marker < 0 ? body : body.slice(0, marker);
}

function validSource(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export async function auditReviewedBodies({files=[],readText}) {
  const errors = [];
  const seen = new Set();
  const digest = /^[a-f0-9]{64}$/;
  let registered = 0;
  for (const row of files) {
    const path = row?.path;
    const date = Date.parse(row?.reviewedAt);
    const valid = typeof path === 'string' && /^src\/content\/(?:[\w-]+\/)+(?:en|ja|zh)\.md$/.test(path) &&
      digest.test(row.originalHash) && digest.test(row.revisedHash) && row.originalHash !== row.revisedHash &&
      typeof row.reason === 'string' && row.reason.trim().length > 0 &&
      Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === row.reviewedAt &&
      Array.isArray(row.sourceUrls) && row.sourceUrls.length > 0 && row.sourceUrls.every(validSource);
    if (!valid || seen.has(path)) {
      errors.push(`Invalid reviewed body amendment ${path || '(missing path)'}`);
      continue;
    }
    seen.add(path);
    try {
      const actual = hash(migratedBody(await readText(path)));
      if (actual === row.revisedHash) registered++;
      else errors.push(`Reviewed body changed ${path}`);
    } catch (error) {
      errors.push(`Reviewed body unavailable ${path}: ${error.message}`);
    }
  }
  return {registered,errors};
}

export async function auditMigratedBodies({files, moves, amendments, readText}) {
  const baseline = new Map(files.map(({path,bodyHash}) => [path,bodyHash]));
  const relocated = new Map(moves.map(({from,to}) => [from,to]));
  const revisions = new Map();
  const errors = [];
  const digest = /^[a-f0-9]{64}$/;
  for (const row of amendments) {
    const date = Date.parse(row?.reviewedAt);
    const valid = baseline.has(row?.path) && row.originalHash === baseline.get(row.path) &&
      digest.test(row.revisedHash) && row.revisedHash !== row.originalHash &&
      typeof row.reason === 'string' && row.reason.trim().length > 0 &&
      Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === row.reviewedAt &&
      Array.isArray(row.sourceUrls) && row.sourceUrls.length > 0 && row.sourceUrls.every(validSource);
    if (!valid) errors.push(`Invalid body amendment ${row?.path || '(missing path)'}`);
    else if (revisions.has(row.path)) errors.push(`Duplicate body amendment ${row.path}`);
    else revisions.set(row.path, row.revisedHash);
  }

  let preserved = 0;
  let amended = 0;
  for (const {path,bodyHash} of files) {
    let current = path;
    const visited = new Set();
    while (relocated.has(current) && !visited.has(current)) {
      visited.add(current);
      current = relocated.get(current);
    }
    try {
      const actual = hash(migratedBody(await readText(current)));
      const replacement = revisions.get(path);
      if (replacement && actual === replacement) amended++;
      else if (!replacement && actual === bodyHash) preserved++;
      else errors.push(`${replacement ? 'Amended' : 'Original'} body changed ${path}`);
    } catch (error) {
      errors.push(`Migration body unavailable ${current}: ${error.message}`);
    }
  }
  return {preserved,amended,errors};
}
