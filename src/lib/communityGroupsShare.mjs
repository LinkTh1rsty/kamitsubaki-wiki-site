const QQ_CODE_RE = /^\d{5,12}$/;
const QQ_AUTO_AVATAR_RE = /^https:\/\/p\.qlogo\.cn\/gh\/(\d{5,12})\/\1\/(?:0|40|100|160|640)?$/i;
const QQ_SHARE_HOSTS = new Set(['qm.qq.com', 'qun.qq.com', 'jq.qq.com']);
const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 65536;

const GENERIC_QQ_TITLES = new Set([
  'qq',
  '腾讯qq',
  'qq群',
  '手机qq',
  'qq群聊',
  '加入群聊',
  '加群',
  '提示',
  '温馨提示',
  '安全提示',
  '安全验证',
  '页面不存在',
  '链接已失效',
  '分享',
  '群资料',
]);

function clipChars(value, max) {
  return [...value.trim()].slice(0, max).join('');
}

function cleanControlChars(value) {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if ((code >= 0x00 && code <= 0x08) || code === 0x0b || code === 0x0c || (code >= 0x0e && code <= 0x1f) || code === 0x7f) {
      continue;
    }
    out += ch;
  }
  return out;
}

export function isValidQqGroupCode(value) {
  return typeof value === 'string' && QQ_CODE_RE.test(value.trim());
}

export function qqGroupAvatarUrl(groupCode, size = 640) {
  if (typeof groupCode !== 'string') return '';
  const code = groupCode.trim();
  if (!QQ_CODE_RE.test(code)) return '';
  return `https://p.qlogo.cn/gh/${code}/${code}/${size}`;
}

export function isAutoQqGroupAvatarUrl(url) {
  return typeof url === 'string' && QQ_AUTO_AVATAR_RE.test(url.trim());
}

export function safeHttpsUrl(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname.includes('.')) {
      return '';
    }
    const host = url.hostname.replace(/\.+$/, '');
    if (!/^[a-z0-9.-]+$/i.test(host) || !/[a-z]/i.test(host.split('.').at(-1) || '') || /[\s\\]/.test(trimmed)) {
      return '';
    }
    return url.href;
  } catch {
    return '';
  }
}

export function resolveGroupAvatarUrl(group) {
  if (!group) return '';
  const explicit = safeHttpsUrl(group.avatarUrl);
  if (explicit) return explicit;
  if (group.platform === 'qq' && isValidQqGroupCode(group.groupCode)) {
    return qqGroupAvatarUrl(group.groupCode, 640);
  }
  return '';
}

export function isAllowedQqInviteUrl(rawUrl) {
  const safe = safeHttpsUrl(rawUrl);
  if (!safe) return false;
  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase();
  const hasPath = /^\/[^/]+/.test(parsed.pathname);
  if (host === 'qm.qq.com') return hasPath;
  if (host === 'qun.qq.com') return hasPath;
  if (host === 'jq.qq.com') return hasPath || Boolean(parsed.searchParams.get('k'));
  return false;
}

function decodeBase64Utf8(encoded) {
  const normalized = encoded.trim().replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  if (!normalized || normalized.length > 8192) return '';
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

export function extractQqGroupCodeFromUrl(rawUrl) {
  const safe = safeHttpsUrl(rawUrl);
  if (!safe) return '';
  const parsed = new URL(safe);
  const host = parsed.hostname.toLowerCase();

  if (host === 'p.qlogo.cn') {
    const match = /^\/gh\/(\d{5,12})\/\1(?:\/|$)/.exec(parsed.pathname);
    return match ? match[1] : '';
  }

  for (const key of ['group_code', 'groupCode', 'guin', 'gc']) {
    const candidate = parsed.searchParams.get(key)?.trim() || '';
    if (QQ_CODE_RE.test(candidate)) return candidate;
  }

  if (parsed.searchParams.get('card_type') === 'group') {
    const uin = parsed.searchParams.get('uin')?.trim() || '';
    if (QQ_CODE_RE.test(uin)) return uin;
  }

  const busiData = parsed.searchParams.get('busi_data');
  if (busiData) {
    const decoded = decodeBase64Utf8(busiData);
    if (decoded) {
      try {
        const json = JSON.parse(decoded);
        for (const key of ['groupCode', 'group_code', 'guin', 'gc']) {
          const val = json[key];
          const str = typeof val === 'number' ? String(val) : typeof val === 'string' ? val.trim() : '';
          if (QQ_CODE_RE.test(str)) return str;
        }
      } catch {
        const fallback = /"(?:groupCode|group_code|guin|gc)"\s*:\s*"?(\d{5,12})"?/.exec(decoded);
        if (fallback) return fallback[1];
      }
    }
  }

  return '';
}

function normalizeCandidateUrl(raw) {
  const stripped = raw.trim().replace(/[。，,；;！!）)】』》”’"'<>]+$/u, '');
  const upgraded = stripped.replace(/^http:\/\/((?:qm|qun|jq)\.qq\.com\b)/i, 'https://$1');
  return safeHttpsUrl(upgraded);
}

function classifyUrl(url) {
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;
  const hasPath = /^\/[^/]+/.test(path);

  if (isAllowedQqInviteUrl(url)) {
    return { platform: 'qq', inviteUrl: url, groupCode: extractQqGroupCodeFromUrl(url) };
  }
  if (host === 'p.qlogo.cn') {
    const code = extractQqGroupCodeFromUrl(url);
    if (code) return { platform: 'qq', inviteUrl: '', groupCode: code };
  }
  if ((host === 'discord.gg' && hasPath) || (host === 'discord.com' && /^\/invite\/[^/]+/.test(path))) {
    return { platform: 'discord', inviteUrl: url, groupCode: '' };
  }
  if (host === 'line.me' && /^\/ti\/g2\/[^/]+/.test(path)) {
    return { platform: 'line', inviteUrl: url, groupCode: '' };
  }
  if (host === 't.me' && hasPath) {
    const slug = path.slice(1).split('/')[0] || '';
    const handle = /^[A-Za-z0-9_]{5,32}$/.test(slug) && slug.toLowerCase() !== 'joinchat' ? `@${slug}` : '';
    return { platform: 'telegram', inviteUrl: url, groupCode: handle };
  }
  if (['kook.top', 'www.kookapp.cn'].includes(host) && hasPath) {
    return { platform: 'kook', inviteUrl: url, groupCode: '' };
  }
  return { platform: '', inviteUrl: '', groupCode: '' };
}

function cleanCandidateName(raw) {
  const cleaned = cleanControlChars(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const stripped = cleaned.replace(/(?:\s*[-_|—–·]\s*(?:腾讯\s*QQ|QQ\s*群|QQ|加入群聊))+$/i, '').trim();
  const finalName = clipChars(stripped || cleaned, 60);
  if (!finalName || GENERIC_QQ_TITLES.has(finalName.toLowerCase())) return '';
  return finalName;
}

function extractNameFromShareText(text, hasInviteUrl = false) {
  const targetedPatterns = [
    /(?:点击链接加入群聊|加入(?:QQ)?群聊?|邀请你加入(?:群聊)?)\s*[【\[「『]([^】\]」』\r\n]{1,80})[】\]」』]/u,
    /[【\[「『]([^】\]」』\r\n]{1,80})[】\]」』]\s*(?:[:：]|https?:\/\/(?:qm|qun|jq)\.qq\.com)/u,
  ];
  for (const pattern of targetedPatterns) {
    const match = pattern.exec(text);
    if (match?.[1]) {
      const candidate = cleanCandidateName(match[1]);
      if (candidate) return candidate;
    }
  }
  if (/qq\.com|群聊|群号/i.test(text)) {
    const generic = /【([^】\r\n]{2,80})】/.exec(text);
    if (generic?.[1]) {
      const candidate = cleanCandidateName(generic[1]);
      if (candidate) return candidate;
    }
  }
  if (hasInviteUrl) {
    const firstUrlIndex = text.search(/https?:\/\//i);
    if (firstUrlIndex > 0) {
      const leadLine = (text.slice(0, firstUrlIndex).split(/[\r\n]+/).at(-1) || '').trim();
      const strippedLead = leadLine
        .replace(/^(?:点击链接加入群聊|点击加入(?:群聊)?|加入(?:QQ)?群聊?|邀请你加入(?:群聊)?|群聊?链接|邀请链接)\s*[:：\-—–]?\s*/iu, '')
        .replace(/\s*[:：\-—–|]+\s*$/u, '')
        .trim();
      if (
        strippedLead &&
        [...strippedLead].length >= 2 &&
        [...strippedLead].length <= 40 &&
        !/^\d+$/.test(strippedLead) &&
        !/https?:\/\//i.test(strippedLead) &&
        !/^(?:qq\s*群号?|群号|群聊号码|群号码|group[\s_-]*(?:id|code))$/i.test(strippedLead)
      ) {
        const candidate = cleanCandidateName(strippedLead);
        if (candidate) return candidate;
      }
    }
  }
  return '';
}

function extractQqCodeFromShareText(text, hasQqContext) {
  const trimmed = text.trim();
  if (QQ_CODE_RE.test(trimmed)) return trimmed;

  const labeled =
    /(?:QQ\s*群号?|群聊号码|群号码|群号|group[\s_-]*(?:id|code))\s*[:：#（(]?\s*(\d{5,12})/i.exec(text);
  if (labeled?.[1]) return labeled[1];

  if (hasQqContext) {
    const withoutUrls = text.replace(/https?:\/\/\S+/gi, ' ');
    const standalone = withoutUrls.match(/(?:^|[^\d])(\d{6,12})(?:$|[^\d])/g);
    if (standalone && standalone.length === 1) {
      const digits = standalone[0].match(/\d{6,12}/);
      if (digits?.[0] && QQ_CODE_RE.test(digits[0])) return digits[0];
    }
  }
  return '';
}

export function parseGroupShareText(rawText) {
  const text = typeof rawText === 'string' ? cleanControlChars(rawText).trim().slice(0, 4096) : '';
  const detected = new Set();
  const warnings = [];

  if (!text) {
    return {
      platform: '',
      groupCode: '',
      inviteUrl: '',
      resolvedUrl: '',
      name: '',
      summary: '',
      avatarUrl: '',
      needsRemoteResolve: false,
      resolvedRemotely: false,
      detectedFields: [],
      warnings,
    };
  }

  let platform = '';
  let inviteUrl = '';
  let groupCode = '';
  let name = '';
  let avatarUrl = '';

  const urlMatches = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  for (const rawUrl of urlMatches) {
    const normalized = normalizeCandidateUrl(rawUrl);
    if (!normalized) continue;
    const classified = classifyUrl(normalized);
    if (classified.platform) {
      platform = classified.platform;
      if (classified.inviteUrl) inviteUrl = classified.inviteUrl;
      if (classified.groupCode) groupCode = classified.groupCode;
      break;
    }
  }

  const hasQqContext = platform === 'qq' || /qq|群聊|群号/i.test(text);
  if (!groupCode) {
    const code = extractQqCodeFromShareText(text, hasQqContext);
    if (code) {
      groupCode = code;
      if (!platform) platform = 'qq';
    }
  }

  if (platform || hasQqContext) {
    name = extractNameFromShareText(text, Boolean(inviteUrl));
  }

  if (platform === 'qq' && isValidQqGroupCode(groupCode)) {
    avatarUrl = qqGroupAvatarUrl(groupCode, 640);
  }

  if (platform) detected.add('platform');
  if (name) detected.add('name');
  if (groupCode) detected.add('groupCode');
  if (inviteUrl) detected.add('inviteUrl');
  if (avatarUrl) detected.add('avatarUrl');

  const needsRemoteResolve =
    platform === 'qq' && Boolean(inviteUrl) && isAllowedQqInviteUrl(inviteUrl) && (!groupCode || !name);

  return {
    platform,
    groupCode,
    inviteUrl,
    resolvedUrl: inviteUrl,
    name,
    summary: '',
    avatarUrl,
    needsRemoteResolve,
    resolvedRemotely: false,
    detectedFields: [...detected],
    warnings,
  };
}

function decodeHtmlEntities(value) {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function extractMetaContent(html, attrName, attrValue) {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tagRe = /<meta\b[^>]*>/gi;
  for (const match of html.matchAll(tagRe)) {
    const tag = match[0];
    const keyRe = new RegExp(`\\b${attrName}\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped})(?=[\\s/>])`, 'i');
    if (!keyRe.test(tag)) continue;
    const contentMatch = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = contentMatch?.[1] ?? contentMatch?.[2] ?? '';
    if (value.trim()) return decodeHtmlEntities(value.trim());
  }
  return '';
}

function extractQqInfoFromHtml(html) {
  let groupCode = '';
  const codePatterns = [
    /p\.qlogo\.cn\/gh\/(\d{5,12})\/\1(?:\/|["'?\\])/i,
    /"(?:groupCode|group_code|guin)"\s*:\s*"?(\d{5,12})"?/i,
    /[?&](?:group_code|groupCode|guin)=(\d{5,12})\b/i,
    /群号\s*[:：]\s*(\d{5,12})/,
  ];
  for (const pattern of codePatterns) {
    const match = pattern.exec(html);
    if (match?.[1] && QQ_CODE_RE.test(match[1])) {
      groupCode = match[1];
      break;
    }
  }

  let name = '';
  const rawOgTitle = extractMetaContent(html, 'property', 'og:title') || extractMetaContent(html, 'name', 'title');
  if (rawOgTitle) {
    name = cleanCandidateName(rawOgTitle);
  }
  if (!name) {
    const titleMatch = /<title[^>]*>([^<]{1,120})<\/title>/i.exec(html);
    if (titleMatch?.[1]) {
      name = cleanCandidateName(decodeHtmlEntities(titleMatch[1]));
    }
  }
  if (!name) {
    const jsonName = /"(?:groupName|group_name)"\s*:\s*"([^"\\]{1,80})"/i.exec(html);
    if (jsonName?.[1]) {
      name = cleanCandidateName(jsonName[1]);
    }
  }

  let summary = '';
  const rawDesc =
    extractMetaContent(html, 'property', 'og:description') ||
    extractMetaContent(html, 'name', 'description');
  if (rawDesc) {
    const cleanedDesc = cleanControlChars(rawDesc).replace(/\s+/g, ' ').trim();
    if (
      cleanedDesc.length >= 4 &&
      !/点击链接加入群聊|使用手机\s*QQ|扫一扫|腾讯\s*QQ|加入\s*QQ\s*群/i.test(cleanedDesc)
    ) {
      summary = clipChars(cleanedDesc, 140);
    }
  }

  return { groupCode, name, summary };
}

async function readBoundedText(response, maxBytes) {
  if (!response.body) return (await response.text()).slice(0, maxBytes);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
      total += Math.min(value.byteLength, remaining);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

function isWhitelistedQqHost(rawUrl) {
  const safe = safeHttpsUrl(rawUrl);
  if (!safe) return false;
  return QQ_SHARE_HOSTS.has(new URL(safe).hostname.toLowerCase());
}

export async function resolveQqShareInput(rawInput, options = {}) {
  const parsed = parseGroupShareText(rawInput);
  if (!parsed.needsRemoteResolve || !parsed.inviteUrl || !isWhitelistedQqHost(parsed.inviteUrl)) {
    return parsed;
  }

  const fetchFn = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs ?? 4500;
  let currentUrl = parsed.inviteUrl;
  let groupCode = parsed.groupCode;
  let name = parsed.name;
  let summary = parsed.summary;
  let resolvedRemotely = false;
  const warnings = [...parsed.warnings];

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9',
  };

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetchFn(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});
        if (!location) break;
        let nextUrl = '';
        try {
          nextUrl = new URL(location, currentUrl).href.replace(/^http:\/\/((?:qm|qun|jq)\.qq\.com\b)/i, 'https://$1');
        } catch {
          break;
        }
        if (!isWhitelistedQqHost(nextUrl)) {
          warnings.push('redirect_outside_qq');
          break;
        }
        currentUrl = nextUrl;
        resolvedRemotely = true;
        const hopCode = extractQqGroupCodeFromUrl(currentUrl);
        if (hopCode && !groupCode) {
          groupCode = hopCode;
        }
        if (groupCode && name) break;
        continue;
      }

      if (response.ok) {
        resolvedRemotely = true;
        const finalCode = extractQqGroupCodeFromUrl(response.url || currentUrl);
        if (finalCode && !groupCode) groupCode = finalCode;
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html') && (!groupCode || !name || !summary)) {
          const html = await readBoundedText(response, MAX_HTML_BYTES);
          const extracted = extractQqInfoFromHtml(html);
          if (extracted.groupCode && !groupCode) groupCode = extracted.groupCode;
          if (extracted.name && !name) name = extracted.name;
          if (extracted.summary && !summary) summary = extracted.summary;
        } else {
          await response.body?.cancel().catch(() => {});
        }
      } else {
        await response.body?.cancel().catch(() => {});
        warnings.push('remote_http_error');
      }
      break;
    }
  } catch {
    warnings.push('remote_resolve_failed');
  }

  const avatarUrl = groupCode ? qqGroupAvatarUrl(groupCode, 640) : parsed.avatarUrl;
  const detected = new Set(parsed.detectedFields);
  if (name) detected.add('name');
  if (groupCode) detected.add('groupCode');
  if (avatarUrl) detected.add('avatarUrl');
  if (summary) detected.add('summary');
  if (!groupCode && !warnings.length) warnings.push('group_code_not_found');

  return {
    ...parsed,
    groupCode,
    name,
    summary,
    avatarUrl,
    resolvedUrl: currentUrl,
    needsRemoteResolve: false,
    resolvedRemotely,
    detectedFields: [...detected],
    warnings,
  };
}
