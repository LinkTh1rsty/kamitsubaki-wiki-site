import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { toast } from 'sonner';
import type { ImageUploadScope } from './image-upload-context';
import { enqueueMediaUpload } from './media-workbench-client';
import { loadLastMediaRights } from '../../../../src/lib/mediaRightsPresets.mjs';

export type ImageGridItem = {
  url: string;
  text: string;
  caption?: string;
};

export type DocumentImageUsage = {
  url: string;
  alt: string;
  caption: string;
  kind: 'image' | 'image-grid' | 'cover';
  position?: number;
  gridIndex?: number;
  size?: string;
  credit?: string;
};

export function replaceEditorImageUrl(editor: Editor, oldUrl: string, newUrl: string, newAlt?: string) {
  if (!editor || editor.isDestroyed || !oldUrl || !newUrl || oldUrl === newUrl) return false;
  const tr = editor.state.tr;
  let mutated = false;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'image' && node.attrs.src === oldUrl) {
      tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        src: newUrl,
        ...(newAlt && !node.attrs.alt ? { alt: newAlt } : {}),
      });
      mutated = true;
    } else if (node.type.name === 'imageGrid' && Array.isArray(node.attrs.items)) {
      let changed = false;
      const nextItems = (node.attrs.items as ImageGridItem[]).map((item) => {
        if (item.url === oldUrl) {
          changed = true;
          return { ...item, url: newUrl, ...(newAlt && !item.text ? { text: newAlt } : {}) };
        }
        return item;
      });
      if (changed) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, items: nextItems });
        mutated = true;
      }
    }
  });
  if (mutated) {
    tr.setMeta('addToHistory', false);
    editor.view.dispatch(closeHistory(tr));
  }
  return mutated;
}

export function extractDocumentImages(editor: Editor | null, metadata: Record<string, any> = {}): DocumentImageUsage[] {
  const list: DocumentImageUsage[] = [];
  const coverUrl = String(metadata?.presentation?.image || metadata?.image || '').trim();
  if (coverUrl) {
    list.push({
      url: coverUrl,
      alt: String(metadata?.name || metadata?.title || '词条封面'),
      caption: '',
      kind: 'cover',
    });
  }
  if (!editor || editor.isDestroyed) return list;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'image' && node.attrs.src) {
      list.push({
        url: String(node.attrs.src),
        alt: String(node.attrs.alt || ''),
        caption: String(node.attrs.caption || ''),
        kind: 'image',
        position: pos,
        size: node.attrs.size || 'default',
        credit: node.attrs.credit || '',
      });
    } else if (node.type.name === 'imageGrid' && Array.isArray(node.attrs.items)) {
      (node.attrs.items as ImageGridItem[]).forEach((item, index) => {
        if (!item?.url) return;
        list.push({
          url: String(item.url),
          alt: String(item.text || ''),
          caption: String(item.caption || ''),
          kind: 'image-grid',
          position: pos,
          gridIndex: index,
        });
      });
    }
  });
  return list;
}

export function mergeImageWithNextIntoGrid(editor: Editor, position: number): boolean {
  if (!editor || editor.isDestroyed) return false;
  const doc = editor.state.doc;
  const current = doc.nodeAt(position);
  if (!current || current.type.name !== 'image') return false;
  const nextPos = position + current.nodeSize;
  const next = nextPos < doc.content.size ? doc.nodeAt(nextPos) : null;
  if (!next || (next.type.name !== 'image' && next.type.name !== 'imageGrid')) return false;

  const firstItem: ImageGridItem = {
    url: String(current.attrs.src || ''),
    text: String(current.attrs.alt || ''),
    caption: String(current.attrs.caption || ''),
  };

  let items: ImageGridItem[];
  let cols = 2;
  let caption = '';
  if (next.type.name === 'image') {
    items = [
      firstItem,
      {
        url: String(next.attrs.src || ''),
        text: String(next.attrs.alt || ''),
        caption: String(next.attrs.caption || ''),
      },
    ];
  } else {
    items = [firstItem, ...((next.attrs.items as ImageGridItem[]) || [])];
    cols = Math.max(2, Math.min(4, Number(next.attrs.cols) || Math.min(items.length, 3)));
    caption = String(next.attrs.caption || '');
  }

  const gridNode = editor.schema.nodes.imageGrid?.create({ cols, caption, items });
  if (!gridNode) return false;
  const tr = editor.state.tr.replaceWith(position, nextPos + next.nodeSize, gridNode);
  editor.view.dispatch(tr);
  return true;
}

export function mergeUrlsIntoImageGrid(editor: Editor, urls: string[]): boolean {
  if (!editor || editor.isDestroyed || urls.length < 2) return false;
  const targetSet = new Set(urls);
  const matched: { pos: number; end: number; item: ImageGridItem }[] = [];
  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === 'image' && targetSet.has(String(node.attrs.src || ''))) {
      matched.push({
        pos: offset,
        end: offset + node.nodeSize,
        item: {
          url: String(node.attrs.src || ''),
          text: String(node.attrs.alt || ''),
          caption: String(node.attrs.caption || ''),
        },
      });
    }
  });
  if (matched.length < 2) return false;
  // Ensure matched blocks are contiguous top-level image nodes
  for (let i = 1; i < matched.length; i += 1) {
    if (matched[i].pos !== matched[i - 1].end) return false;
  }
  const cols = Math.max(2, Math.min(4, matched.length));
  const gridNode = editor.schema.nodes.imageGrid?.create({
    cols,
    caption: '',
    items: matched.map((m) => m.item),
  });
  if (!gridNode) return false;
  const tr = editor.state.tr.replaceWith(matched[0].pos, matched[matched.length - 1].end, gridNode);
  editor.view.dispatch(tr);
  return true;
}

export function isImageLikeFile(file: File): boolean {
  if (!file) return false;
  if (/^image\//i.test(file.type || '')) return true;
  return /\.(?:png|jpe?g|webp|gif|heic|heif|avif|bmp|tiff?)$/i.test(file.name || '');
}

export function insertUploadingImages(
  editor: Editor,
  files: File[],
  scope: ImageUploadScope,
  options: { insertAt?: number; asGrid?: boolean } = {},
) {
  const imageFiles = files.filter(isImageLikeFile);
  if (!imageFiles.length || !editor || editor.isDestroyed) return [];
  const lastMemory = loadLastMediaRights(scope.key);
  const trackedUrls: string[] = [];
  const tasks = imageFiles.map((file) => {
    const task = enqueueMediaUpload(file, {
      scopeKey: scope.key,
      purpose: scope.purpose,
      initialNotes: lastMemory
        ? {
            author: lastMemory.author || '',
            sourceTitle: lastMemory.sourceTitle || '',
            sourceUrl: lastMemory.sourceUrl || '',
            rightsBasis: lastMemory.rightsBasis || '',
            rightsEvidence: lastMemory.rightsEvidence || '',
            syncToGallery: false,
          }
        : undefined,
      callbacks: {
        isCurrent: () => scope.isCurrent() && !editor.isDestroyed,
        onRemember: (attachment) => scope.remember(attachment),
        onReplaceUrl: (oldUrl, newUrl, { attachment }) => {
          const idx = trackedUrls.indexOf(oldUrl);
          if (idx >= 0) trackedUrls[idx] = newUrl;
          replaceEditorImageUrl(editor, oldUrl, newUrl, attachment.alt);
        },
      },
    });
    trackedUrls.push(task.tempUrl);
    return task;
  });

  const pos = options.insertAt ?? editor.state.selection.to;
  if (options.asGrid && tasks.length >= 2) {
    const cols = Math.max(2, Math.min(4, tasks.length));
    editor
      .chain()
      .focus()
      .insertContentAt(pos, {
        type: 'imageGrid',
        attrs: {
          cols,
          caption: '',
          items: tasks.map((task) => ({ url: task.tempUrl, text: task.alt, caption: '' })),
        },
      })
      .run();
  } else {
    const nodes = tasks.map((task) => ({
      type: 'image',
      attrs: {
        src: task.tempUrl,
        alt: task.alt,
        title: null,
        caption: '',
        size: 'default',
        credit: '',
        creditUrl: '',
      },
    }));
    editor.chain().focus().insertContentAt(pos, nodes).run();
    if (tasks.length >= 2) {
      toast.info(`已插入 ${tasks.length} 张图片并正在后台并发上传`, {
        duration: 7000,
        action: {
          label: '合并为并排画廊',
          onClick: () => {
            if (mergeUrlsIntoImageGrid(editor, trackedUrls)) {
              toast.success('已合并为多图并排画廊，可在画廊上方切换 2/3/4 列。');
            }
          },
        },
      });
    }
  }
  return tasks;
}
