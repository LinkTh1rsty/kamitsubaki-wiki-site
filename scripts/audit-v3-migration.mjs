import { readFile } from 'node:fs/promises';
import { auditMigratedBodies, auditReviewedBodies } from './v3/body-audit.mjs';

const [report, relocation, amendments] = await Promise.all(
  ['migration-report', 'content-layout', 'content-amendments'].map(async (name) =>
    JSON.parse(await readFile(`docs/v3/reports/${name}.json`, 'utf8')),
  ),
);
const readText = (path) => readFile(path, 'utf8');
const [audit, review] = await Promise.all([
  auditMigratedBodies({
    files: report.files,
    moves: relocation.moves,
    amendments: amendments.files,
    readText,
  }),
  auditReviewedBodies({
    files: amendments.reviewedBodies,
    readText,
  }),
]);
const errors = [...audit.errors, ...review.errors];
console.log(
  JSON.stringify(
    {
      preserved: audit.preserved,
      amended: audit.amended,
      registered: review.registered,
      errors: errors.length,
    },
    null,
    2,
  ),
);
for (const error of errors.slice(0, 50)) console.error(error);
process.exitCode = errors.length ? 1 : 0;
