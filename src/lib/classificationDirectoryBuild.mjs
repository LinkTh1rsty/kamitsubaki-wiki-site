import { classificationCopy, classificationEntries } from './classificationTree.mjs';
import { entityLabel } from './entityLabels.mjs';
import { imageAttributes, thumbnailUrl } from './imageAssets.mjs';

export function resolveBranchData(registry, node, locale) {
  const allEntries = classificationEntries(registry, node, locale);
  const entries = allEntries.filter((entry) => !node.overviewIds?.includes(entry.data.id));
  const own = (node.overviewIds || node.ids || [])
    .map((id) => registry.resolveEntity(id, locale))
    .filter(Boolean);
  if (node.children) {
    const nested = new Set(
      node.children.flatMap((child) =>
        classificationEntries(registry, child, locale).map((entry) => entry.data.id),
      ),
    );
    for (const entry of entries) {
      if (!nested.has(entry.data.id) && !own.some((item) => item.data.id === entry.data.id)) {
        own.push(entry);
      }
    }
  }
  return { entries, own };
}

export function serializeDirectoryEntry(entry, locale) {
  const data = entry.data;
  const title = data.name || data.title || '';
  const subtitle = data.romanizedName || data.romanizedTitle || entityLabel(data.entityType, locale);
  const item = {
    u: entry.url,
    t: title,
    s: subtitle,
  };
  const sourceImage = data.presentation?.image;
  if (sourceImage) {
    const image = imageAttributes(sourceImage, { widths: [192], sizes: '48px' });
    item.ip = thumbnailUrl(sourceImage, 960);
    item.img = {
      o: sourceImage,
      src: image.src,
      ...(image.srcset ? { ss: image.srcset } : {}),
      ...(image.width ? { w: image.width } : {}),
      ...(image.height ? { h: image.height } : {}),
    };
  }
  if (data.lifecycle?.archive?.mode === 'permanent') item.a = 1;
  if (data.contentStatus === 'stub') item.p = 1;
  if (data.tags?.includes('verification-required') || data.id === 'allt-studio') item.v = 1;
  return item;
}

export function buildRootDirectoryPayload(registry, rootNode, locale) {
  const copy = classificationCopy(locale);
  const branches = {};

  function collect(node) {
    const { entries, own } = resolveBranchData(registry, node, locale);
    const branchPayload = {};
    if (own.length > 0 && (node.children || node.overviewIds)) {
      branchPayload.own = own.map((entry) => serializeDirectoryEntry(entry, locale));
    }
    if (!node.children) {
      branchPayload.entries = entries.map((entry) => serializeDirectoryEntry(entry, locale));
    }
    if (branchPayload.own || branchPayload.entries) {
      branches[node.id] = branchPayload;
    }
    for (const child of node.children || []) {
      collect(child);
    }
  }

  collect(rootNode);
  return {
    v: 1,
    locale,
    root: rootNode.id,
    copy: {
      placeholder: copy.placeholder,
      verification: copy.verification,
    },
    branches,
  };
}
