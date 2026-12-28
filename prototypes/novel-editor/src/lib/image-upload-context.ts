import { createContext } from 'react';
import type { ReviewAttachment } from './review-attachments';
import type { ArticleImage } from './article-document';

export type ImageUploadScope = {
  purpose: 'entry' | 'article';
  key: string;
  locale: string;
  documentTitle: string;
  authorName: string;
  isCurrent: () => boolean;
  lookup: (url: string) => { attachment?: ReviewAttachment; image?: ArticleImage };
  listAttachments: () => ReviewAttachment[];
  remember: (attachment: ReviewAttachment) => void;
  forget: (url: string) => void;
  updateMediaNote: (url: string, patch: Partial<ArticleImage>) => void;
  openMediaDrawer?: (focusUrl?: string) => void;
  setAsCover?: (url: string) => void;
  getCoverUrl?: () => string;
};
export const ImageUploadContext = createContext<ImageUploadScope | null>(null);
