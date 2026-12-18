import { hashClient } from '../nearby/http.mjs';

const reportHeader = 'x-community-group-report-client';
const encoder = new TextEncoder();
const maxAge = 60_000;
const getKey = (secret, usage) => crypto.subtle.importKey(
  'raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, [usage],
);
const payload = (id, hash, time) => encoder.encode(JSON.stringify(['community-group-report', id, hash, time]));

export function groupReportId(path) {
  const route = /^\/api\/community-groups\/([a-zA-Z0-9_-]{1,100})\/reports\/?$/.exec(path)
    || /^\/api\/community-groups\/items\/([a-zA-Z0-9_-]{1,100})\/report\/?$/.exec(path);
  return route?.[1];
}

export async function groupReportProxyHeaders(request, secret) {
  const id = request.method === 'POST' && groupReportId(new URL(request.url).pathname);
  const ip = request.headers.get('cf-connecting-ip');
  if (!secret || !id || !ip) return {};
  const hash = await hashClient(request);
  const time = String(Date.now());
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await getKey(secret, 'sign'), payload(id, hash, time)));
  const hex = Array.from(signature, byte => byte.toString(16).padStart(2, '0')).join('');
  return {[reportHeader]: `${hash}.${time}.${hex}`};
}

export async function groupReportClient(request, id, secret) {
  const proof = request.headers.get(reportHeader) ?? '';
  const match = secret && /^(ip-[a-f0-9]{16})\.(\d{13})\.([a-f0-9]{64})$/.exec(proof);
  if (match) {
    const [, hash, time, hex] = match;
    if (Math.abs(Date.now() - Number(time)) <= maxAge) {
      const signature = Uint8Array.from(hex.match(/../g), byte => parseInt(byte, 16));
      if (await crypto.subtle.verify('HMAC', await getKey(secret, 'verify'), signature, payload(id, hash, time))) return hash;
    }
  }
  return hashClient(request);
}
