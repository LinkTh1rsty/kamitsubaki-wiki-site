import { foldCjkSearchText } from './cjkSearch.mjs';
import { authorableRelations } from './entityContract.mjs';
import { CHALLENGE_VERSION, shortestPaths } from './dailyChallenge.mjs';

export const CHALLENGE_INDEX_MAX_BYTES = 1024 * 1024;
const ENDPOINT_LIMIT = 96;
const TRACK_LIMIT = 240;
const edgeTypes = new Set([
  ...Object.keys(authorableRelations), 'performed-by', 'credited-to', 'includes-track',
  'performed-track', 'headlined-by', 'guest-performer', 'primaryArtist',
]);
const peopleTypes = new Set(['person', 'virtual-avatar', 'unit', 'software-voice']);
const creatorRoles = new Set(['composer', 'lyricist', 'songwriter', 'composition', 'lyrics', 'songwriting']);
const titleOf = (data) => data.title || data.name;
const romanizedOf = (data) => data.romanizedTitle || data.romanizedName || '';
const yearOf = (date) => /^\d{4}(?:-|$)/.test(date ?? '') ? Number(date.slice(0, 4)) : null;
const unique = (items) => [...new Set(items.filter(Boolean))];
const sortId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function largestComponent(adjacency) {
  const seen = new Set();
  let largest = new Set();
  for (const start of adjacency.keys()) {
    if (seen.has(start)) continue;
    const { distances } = shortestPaths(adjacency, start);
    for (const node of distances.keys()) seen.add(node);
    if (distances.size > largest.size) largest = new Set(distances.keys());
  }
  return largest;
}

function buildGraph(registry, records, publicNode, richTracks) {
  const positions = new Map(records.map(({ id }, position) => [id, position]));
  const links = records.map(() => new Set());
  records.forEach(({ id }, source) => {
    for (const edge of registry.getOutgoingRelations(id)) {
      const target = positions.get(edge.target);
      if (!edgeTypes.has(edge.type) || target === undefined || target === source) continue;
      links[source].add(target);
      links[target].add(source);
    }
  });
  const component = largestComponent(links);
  const kept = records.filter((_, position) => component.has(position));
  const remap = new Map(kept.map(({ id }, position) => [positions.get(id), position]));
  const adjacency = kept.map(({ id }) => [...links[positions.get(id)]].map((target) => remap.get(target)).sort((a, b) => a - b));
  const endpoints = kept
    .map((data, position) => ({ data, position }))
    .filter(({ data, position }) => {
      if (data.contentStatus === 'stub' || !adjacency[position].length) return false;
      if (data.entityType === 'work-track') return richTracks.has(data.id);
      if (peopleTypes.has(data.entityType)) return Boolean(data.roles?.length || data.voiceEngines?.length);
      return Boolean(data.summary || data.releaseDate || data.dateRange?.start || data.sources?.length);
    })
    .sort((a, b) => Number(b.data.entityType !== 'work-track') - Number(a.data.entityType !== 'work-track')
      || adjacency[b.position].length - adjacency[a.position].length || sortId(a.data, b.data))
    .slice(0, ENDPOINT_LIMIT)
    .map(({ position }) => position)
    .sort((a, b) => a - b);
  // Store eligible pairs, so nearby and unreachable endpoints are never drawn.
  const pairs = [];
  for (const [index, start] of endpoints.entries()) {
    const { distances } = shortestPaths(adjacency, start, 5);
    for (const end of endpoints.slice(index + 1)) {
      const distance = distances.get(end);
      if (distance >= 2 && distance <= 5) pairs.push([start, end, distance]);
    }
  }
  return { nodes: kept.map(publicNode), adjacency, pairs };
}

export function buildChallengeIndex(registry, locale) {
  // Keep the playable graph, metadata keys and pool order independent of locale.
  const records = registry.list('zh').map(({ data }) => data).sort(sortId);
  const localized = new Map(registry.list(locale).map((entry) => [entry.data.id, entry]));
  const canonical = new Map(records.map((data) => [data.id, data]));
  const name = (id) => titleOf(localized.get(id)?.data || { name: id });
  const search = (...parts) => unique(parts.flat().map(foldCjkSearchText)).join(' ');
  const publicNode = (data) => {
    const entry = localized.get(data.id);
    const title = titleOf(entry.data);
    const romanized = romanizedOf(entry.data);
    return {
      id: data.id, title, type: data.entityType, url: entry.url, romanized,
      search: search(title, romanized, titleOf(data), romanizedOf(data), entry.data.aliases || [], data.id.replaceAll('-', ' ')),
    };
  };
  const aliasIds = new Map();
  for (const data of records.filter((item) => peopleTypes.has(item.entityType))) {
    for (const alias of unique([data.name, data.romanizedName, ...(data.aliases || [])]).map(foldCjkSearchText)) {
      if (!aliasIds.has(alias)) aliasIds.set(alias, new Set());
      aliasIds.get(alias).add(data.id);
    }
  }
  const creatorKey = ({ entity, name: label }) => {
    if (entity) return entity;
    const folded = foldCjkSearchText(label);
    const aliases = aliasIds.get(folded);
    return aliases?.size === 1 ? [...aliases][0] : `name:${folded}`;
  };
  const tracks = [];
  const people = [];
  for (const data of records) {
    if (data.contentStatus === 'stub') continue;
    if (data.entityType === 'work-track' && data.performers?.length && yearOf(data.releaseDate) && data.credits?.length) {
      const credits = data.credits.filter(({ role }) => creatorRoles.has(role));
      const performerIds = unique(data.performers.map(({ entity }) => entity)).filter((id) => canonical.has(id));
      if (!credits.length || !performerIds.length) continue;
      const incoming = registry.getIncomingRelations(data.id);
      const releases = unique(incoming.filter(({ type }) => type === 'includes-track').map(({ source }) => source));
      const inLive = incoming.some(({ type }) => type === 'performed-track');
      const performers = performerIds.map(name);
      const creators = unique(credits.map((credit) => credit.entity ? name(credit.entity) : credit.name));
      const durationSec = data.duration?.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
      const node = publicNode(data);
      tracks.push({
        ...node, performers, performerIds, year: yearOf(data.releaseDate), creators,
        creatorKeys: unique(credits.map(creatorKey)), durationSec, releaseCount: releases.length, inLive,
        inAlbum: releases.some((id) => ['album', 'live-album'].includes(canonical.get(id)?.releaseType)),
        search: search(node.search, performers, performerIds.map((id) => canonical.get(id)?.romanizedName)),
      });
    }
    if (peopleTypes.has(data.entityType) && (data.roles?.length || data.voiceEngines?.length)) {
      const affiliationIds = unique([
        ...(data.affiliations || []).map(({ organization }) => organization),
        ...(data.relations || []).filter(({ type }) => type === 'member-of' || type === 'affiliated-with').map(({ target }) => target),
      ]).filter((id) => canonical.has(id));
      const node = publicNode(data);
      people.push({
        ...node, roles: data.roles?.length ? data.roles : ['software-voice'],
        year: yearOf(data.lifecycle?.startedAt || data.voiceEngines?.find(({ releaseDate }) => releaseDate)?.releaseDate),
        affiliationIds, affiliations: affiliationIds.map(name),
      });
    }
  }
  const songs = tracks.sort((a, b) => Number(b.inLive) - Number(a.inLive)
    || Number(b.releaseCount > 0) - Number(a.releaseCount > 0)
    || Number(b.durationSec > 0) - Number(a.durationSec > 0) || sortId(a, b)).slice(0, TRACK_LIMIT).sort(sortId);
  const graph = buildGraph(registry, records, publicNode, new Set(songs.map(({ id }) => id)));
  for (const group of Map.groupBy(graph.nodes, (node) => node.title).values()) {
    if (group.length < 2) continue;
    for (const node of group) {
      const data = canonical.get(node.id);
      node.context = unique([
        ...(data.performers || []).map(({ entity }) => name(entity)),
        data.primaryArtist && name(data.primaryArtist),
        yearOf(data.releaseDate || data.dateRange?.start),
      ]).join(' · ');
      node.search = search(node.search, node.context);
    }
    for (const duplicates of Map.groupBy(group, (node) => `${node.type}/${node.context}`).values()) {
      if (duplicates.length < 2) continue;
      for (const node of duplicates) node.context = [node.context, node.id].filter(Boolean).join(' · ');
    }
  }
  if (!graph.pairs.some(([, , steps]) => steps === 3 || steps === 4) || songs.length < 2 || people.length < 2) {
    throw new Error('Daily observation needs daily chain pairs and populated guessing pools.');
  }
  return { version: CHALLENGE_VERSION, graph, songs, people };
}

export function serializeChallengeIndex(index) {
  const json = JSON.stringify(index);
  if (Buffer.byteLength(json) > CHALLENGE_INDEX_MAX_BYTES) {
    throw new Error('Daily observation index exceeds its 1 MiB static asset budget.');
  }
  return json;
}
