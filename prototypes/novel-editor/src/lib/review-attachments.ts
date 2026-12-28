import { parseVisualBlocks } from '../../../../src/lib/visualEditor.mjs';
import MarkdownIt from 'markdown-it';
import type { ArticleImage } from './article-document';

export type GalleryReuseInfo = {
  galleryId: string;
  src: string;
  title?: string;
  author?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  rightsBasis?: string;
  width?: number;
  height?: number;
};

export type ReviewAttachment = {
  url: string;
  originalUrl?: string;
  alt: string;
  source: string;
  gallery?: GalleryReuseInfo;
  staged?: {
    purpose: 'entry' | 'article';
    storage?: 'r2' | 'legacy';
    id: string;
    ownerId: string;
    size: number;
    mime: string;
    width?: number;
    height?: number;
    strippedGps?: boolean;
    convertedFrom?: string;
    source?: string;
    alt?: string;
    image?: ArticleImage;
  };
};

export const PRIVATE_ENTRY_ASSET_RE = /^\/_private\/entry-assets\/([a-f0-9]{64})$/;
export const PRIVATE_ARTICLE_ASSET_RE = /^\/_private\/article-assets\/([a-f0-9]{64})$/;

export function isPrivateEntryAssetUrl(url: string): boolean {
  return PRIVATE_ENTRY_ASSET_RE.test(String(url || ''));
}

export function isPrivateArticleAssetUrl(url: string): boolean {
  return PRIVATE_ARTICLE_ASSET_RE.test(String(url || ''));
}

export function isUploadingAssetUrl(url: string): boolean {
  return String(url || '').startsWith('/_uploading/');
}

const markdown = new MarkdownIt({ html: true });
export function reviewAttachments(content: string, blocks: any[], ledger: ReviewAttachment[] = [], metadata: Record<string, any> = {}): ReviewAttachment[] {
  const images = new Map<string, ReviewAttachment>();
  const referenced = new Set<string>();
  const collect = (nodes: any[]) => {
    for (const node of nodes) {
      if (node.type === 'image') {
        referenced.add(node.url);
        images.set(node.url, { url: node.url, alt: node.text || '', source: node.caption || '' });
      }
      if (node.type === 'image-grid') {
        for (const item of node.items || []) {
          if (item?.url) {
            referenced.add(item.url);
            images.set(item.url, { url: item.url, alt: item.text || '', source: item.caption || '' });
          }
        }
      }
      if (node.type === 'speech-roles') {
        for (const role of node.roles || []) {
          if (role.avatar) {
            referenced.add(role.avatar);
            images.set(role.avatar, { url: role.avatar, alt: role.name + '头像', source: '' });
          }
        }
      }
      if (['details', 'speech'].includes(node.type) && node.text) collect(parseVisualBlocks(node.text));
    }
  };
  collect(blocks);
  const remember = (url: string, alt = '') => {
    if (!url) return;
    referenced.add(url);
    if (!images.has(url)) images.set(url, { url, alt, source: '' });
  };
  const scan = (tokens: ReturnType<typeof markdown.parse>) => {
    for (const token of tokens) {
      if (token.type === 'image') remember(token.attrGet('src') || '', token.content);
      if (token.children) scan(token.children);
      if (token.type === 'html_block' || token.type === 'html_inline') {
        for (const image of token.content.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
          remember(image[1]);
        }
      }
    }
  };
  scan(markdown.parse(content.replace(/^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, ''), {}));
  for (const url of [metadata.image, metadata.presentation?.image]) {
    if (typeof url === 'string' && url) remember(url, metadata.name || metadata.title || '词条封面');
  }
  const saved = ledger
    .filter(asset => referenced.has(asset.url) || (asset.originalUrl && referenced.has(asset.originalUrl)))
    .map(asset => {
      const url = referenced.has(asset.url) ? asset.url : asset.originalUrl!;
      return { ...asset, url, alt: images.get(url)?.alt || asset.alt };
    });
  const implicit = [...referenced]
    .filter(url => url.startsWith('/images/novel-prototype/') || isPrivateEntryAssetUrl(url))
    .map(url => {
      const base = images.get(url)!;
      const entryMatch = url.match(PRIVATE_ENTRY_ASSET_RE);
      if (entryMatch) {
        return {
          ...base,
          staged: {
            purpose: 'entry' as const,
            storage: 'r2' as const,
            id: entryMatch[1],
            ownerId: '',
            size: 0,
            mime: '',
            image: {
              assetId: entryMatch[1],
              alt: base.alt || '',
              caption: base.source || '',
              author: '',
              sourceTitle: '',
              sourceUrl: '',
              rightsBasis: '',
              rightsEvidence: '',
              syncToGallery: false,
            },
          },
        };
      }
      return base;
    });
  return [...new Map([...implicit, ...saved].map(asset => [asset.url, asset])).values()];
}
export function canAdoptSubmission(current: string, submitted: string | undefined, canonical: string) {
  return current === canonical || current === submitted;
}
export async function prepareReviewImage(asset: ReviewAttachment, source: string, request: typeof fetch) {
  const original = asset.originalUrl || asset.url;
  if (!/^\/images\/novel-prototype\/[a-f0-9]{64}\.(png|jpg|webp|gif)$/.test(original) && !(asset.staged?.purpose === 'entry' && /^\/images\/contributions\/[a-f0-9]{64}\.(png|jpg|webp)$/.test(original))) throw Error('这张图片缺少可读取的原图，请返回正文重新选择图片。');
  if (!source.trim() || source.length > 2048 || /[\u0000-\u001f\u007f]/.test(source)) throw Error('请为每张图片填写一行来源链接或授权说明。');
  if (original.endsWith('.gif')) throw Error('GIF 目前只支持本地预览。投稿时请返回正文，改用 PNG、JPEG 或 WebP 图片。');
  let response: Response;
  try { response = await request(original, { credentials: 'same-origin' }); } catch { throw Error('图片读取中断，恢复网络后可重试。正文与原图仍保留在本地。'); }
  if (!response.ok) throw Error('本机原图找不到了，请返回正文重新选择图片。');
  const blob = await response.blob();
  const types: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
  const file = new File([blob], asset.alt || '投稿图片', { type: blob.type || types[original.split('.').at(-1)!] });
  const { imageCandidate, originalImage, imageBase64 } = await import('../../../../src/lib/editorAttachments.mjs');
  const candidate = await imageCandidate(file);
  const metadata = await originalImage(candidate.file, source, asset.alt);
  return { metadata, content: await imageBase64(candidate.file), originalUrl: original, optimized: candidate.optimized };
}
