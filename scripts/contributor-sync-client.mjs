export const CONTRIBUTOR_SYNC_BATCH_SIZE = 1000;

export async function syncContributionEvents({
  apiBase,
  syncToken,
  events,
  source = 'git-history',
  batchSize = CONTRIBUTOR_SYNC_BATCH_SIZE,
  fetchImpl = fetch,
}) {
  if (!Array.isArray(events) || events.length === 0) {
    throw new Error('Contributor sync requires at least one contribution event.');
  }
  if (!Number.isSafeInteger(batchSize) || batchSize <= 0 || batchSize > CONTRIBUTOR_SYNC_BATCH_SIZE) {
    throw new Error(`Contributor sync batch size must be between 1 and ${CONTRIBUTOR_SYNC_BATCH_SIZE}.`);
  }

  const batches = [];
  for (let offset = 0; offset < events.length; offset += batchSize) {
    batches.push(events.slice(offset, offset + batchSize));
  }

  let accepted = 0;
  for (const [index, batch] of batches.entries()) {
    const batchLabel = `${index + 1}/${batches.length}`;
    const maxAttempts = 3;
    let body = {};
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let response;
      try {
        response = await fetchImpl(new URL('/api/contributors/sync', apiBase), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${syncToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'User-Agent': 'kamitsubaki-wiki-contributor-sync/1.0 (+https://github.com/LinkTh1rsty/kamitsubaki-wiki-site)',
          },
          body: JSON.stringify({
            source,
            replaceSource: false,
            events: batch,
          }),
        });
      } catch (err) {
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempt * 1500));
          continue;
        }
        throw err;
      }

      const rawText = typeof response.text === 'function' ? await response.text() : '';
      body = {};
      if (rawText) {
        try {
          body = JSON.parse(rawText);
        } catch {
          body = {
            raw: rawText.slice(0, 240),
            contentType: response.headers?.get?.('content-type') || '',
            cfRay: response.headers?.get?.('cf-ray') || '',
          };
        }
      } else if (typeof response.json === 'function') {
        body = await response.json().catch(() => ({}));
      }

      if (response.ok) break;
      if ((response.status >= 500 || response.status === 429) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 1500));
        continue;
      }
      throw new Error(`Contributor sync batch ${batchLabel} failed with ${response.status}: ${JSON.stringify(body)}`);
    }
    if (Number(body.accepted) !== batch.length) {
      throw new Error(`Contributor sync batch ${batchLabel} accepted ${body.accepted ?? 0} of ${batch.length} events.`);
    }
    accepted += batch.length;
  }

  return { accepted, batches: batches.length };
}
