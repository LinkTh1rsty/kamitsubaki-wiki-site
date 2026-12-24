import { workbenchText as t } from '@/lib/workbench-copy';
import { useContext, useRef, useState } from 'react';
import { Upload, Loader2, RefreshCw, Sparkles, Scissors, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { ImageUploadContext } from '@/lib/image-upload-context';
import type { ArticleImage } from '@/lib/article-document';
import type { ReviewAttachment } from '@/lib/review-attachments';
import { Button } from '@/components/ui/button';
import {
  adoptDuplicateTask,
  compressAndUploadOversizedTask,
  enqueueMediaUpload,
  forceUploadDuplicateTask,
  openImageQuickEdit,
  retryMediaTask,
  useMediaTasks,
} from '@/lib/media-workbench-client';
import { formatMediaBytes } from '../../../../src/lib/mediaPreprocess.mjs';

export function ImageUploader({
  source,
  image,
  dark: _dark,
  currentUrl,
  onUploaded,
  onBusy,
}: {
  source: string;
  image: ArticleImage;
  dark: boolean;
  currentUrl?: string;
  onUploaded: (attachment: ReviewAttachment) => void;
  onBusy: (busy: boolean) => void;
}) {
  const scope = useContext(ImageUploadContext);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [activeTempUrl, setActiveTempUrl] = useState<string>('');
  const [editing, setEditing] = useState(false);

  const tasks = useMediaTasks(scope?.key);
  const activeTask = activeTempUrl ? tasks.find((task) => task.tempUrl === activeTempUrl) : undefined;

  const startUpload = (file: File) => {
    if (!scope) return;
    onBusy(true);
    const task = enqueueMediaUpload(file, {
      scopeKey: scope.key,
      purpose: scope.purpose,
      alt: image.alt || '',
      caption: image.caption || '',
      initialNotes: {
        ...image,
        sourceUrl: image.sourceUrl || (/^https?:\/\//.test(source) ? source : ''),
        sourceTitle: image.sourceTitle || (!/^https?:\/\//.test(source) ? source : ''),
      },
      callbacks: {
        isCurrent: scope.isCurrent,
        onRemember: (attachment) => scope.remember(attachment),
        onReplaceUrl: (_oldUrl, _newUrl, { attachment }) => {
          onBusy(false);
          setActiveTempUrl('');
          onUploaded(attachment);
        },
      },
    });
    setActiveTempUrl(task.tempUrl);
  };

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    startUpload(file);
  };

  const handleQuickEdit = async () => {
    const targetUrl = activeTask?.tempUrl || currentUrl;
    if (!targetUrl) return;
    setEditing(true);
    try {
      const edited = await openImageQuickEdit(targetUrl, {
        locale: scope?.locale || 'zh',
        fallbackName: activeTask?.filename || 'image.png',
      });
      if (edited?.file) {
        startUpload(edited.file);
      }
    } catch (error: any) {
      toast.error(error?.message || '暂时无法打开轻量编辑器。');
    } finally {
      setEditing(false);
    }
  };

  return (
    <section className="wiki-image-upload" aria-label={t('上传图片')}>
      <p className="wiki-node-editor-help">
        默认保留原图直传站内 R2 私有暂存（单张最高 20 MiB，支持 PNG / JPEG / WebP / GIF 及 HEIC 自动转换），上传前自动无损剥离 JPEG GPS 位置信息。
      </p>
      <div
        className="wiki-dropzone"
        data-dragging={dragging || undefined}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          handleFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept="image/png,image/jpeg,image/webp,image/gif,.heic,.heif,.avif"
          onChange={(event) => {
            handleFiles(event.currentTarget.files);
            event.currentTarget.value = '';
          }}
        />
        <Upload className="size-5 text-muted-foreground" aria-hidden="true" />
        <div className="text-center">
          <p className="text-sm font-medium">拖拽图片到这里，或点击选择本地图片</p>
          <p className="text-xs text-muted-foreground">可直接保持原画质上传，不会压损画质；阅读端会自动按屏幕输出 WebP 缩略图</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
            <Upload className="size-3.5" data-icon="inline-start" />
            选择本地图片
          </Button>
          {currentUrl || activeTask ? (
            <Button type="button" variant="outline" size="sm" disabled={editing} onClick={() => void handleQuickEdit()}>
              {editing ? <Loader2 className="size-3.5 animate-spin" data-icon="inline-start" /> : <Scissors className="size-3.5" data-icon="inline-start" />}
              旋转 / 裁剪 / 打码
            </Button>
          ) : null}
        </div>
      </div>

      {activeTask ? (
        <div className="wiki-upload-status-card" data-status={activeTask.status}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium">
              {activeTask.filename} · {formatMediaBytes(activeTask.size)}
              {activeTask.width && activeTask.height ? ` · ${activeTask.width}×${activeTask.height}` : ''}
            </span>
            {activeTask.status === 'uploading' || activeTask.status === 'preparing' || activeTask.status === 'checking-dup' ? (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Loader2 className="size-3 animate-spin" />
                {activeTask.status === 'preparing'
                  ? '预处理中…'
                  : activeTask.status === 'checking-dup'
                    ? '查重公共图库…'
                    : `上传中 ${activeTask.progress}%`}
              </span>
            ) : activeTask.status === 'done' ? (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-3.5" />
                已暂存
              </span>
            ) : null}
          </div>

          {['preparing', 'checking-dup', 'uploading'].includes(activeTask.status) ? (
            <div className="wiki-upload-progress-track">
              <div className="wiki-upload-progress-bar" style={{ width: `${activeTask.progress}%` }} />
            </div>
          ) : null}

          {activeTask.status === 'duplicate' && activeTask.duplicateMatch ? (
            <div className="wiki-upload-callout" data-tone="info">
              <div className="flex items-start gap-2">
                <Sparkles className="mt-0.5 size-4 shrink-0 text-sky-500" />
                <div className="space-y-2 text-xs">
                  <p>
                    公共图库已有相同原图「<strong>{activeTask.duplicateMatch.title || activeTask.duplicateMatch.id}</strong>」。可直接一键复用，免上传且免重复填版权。
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="xs"
                      onClick={() => {
                        const adopted = adoptDuplicateTask(activeTask.tempUrl);
                        if (adopted) {
                          onBusy(false);
                          setActiveTempUrl('');
                        }
                      }}
                    >
                      一键复用（免填版权）
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => forceUploadDuplicateTask(activeTask.tempUrl)}
                    >
                      仍作为新图上传
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {activeTask.status === 'oversized' ? (
            <div className="wiki-upload-callout" data-tone="warn">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
                <div className="space-y-2 text-xs">
                  <p>{activeTask.error || '图片超过 20 MiB 上限。'}</p>
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => void compressAndUploadOversizedTask(activeTask.tempUrl)}
                  >
                    一键瘦身至 20 MiB 内并上传
                  </Button>
                </div>
              </div>
            </div>
          ) : null}

          {activeTask.status === 'error' ? (
            <div className="wiki-upload-callout" data-tone="error">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-destructive">{activeTask.error}</span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    onBusy(true);
                    retryMediaTask(activeTask.tempUrl);
                  }}
                >
                  <RefreshCw className="size-3" data-icon="inline-start" />
                  重试
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
