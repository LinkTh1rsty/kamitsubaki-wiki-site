import { useMemo } from 'react';
import { Sparkles, History, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Field, FieldDescription, FieldGroup, FieldLabel } from './ui/field';
import { ChoiceField, TextField } from './form-fields';
import type { ArticleImage } from '@/lib/article-document';
import {
  buildMediaRightsPreset,
  formatMissingMediaFields,
  loadLastMediaRights,
  mediaPresetCopy,
  missingMediaRefFields,
  rememberLastMediaRights,
} from '../../../../src/lib/mediaRightsPresets.mjs';

const PRESET_IDS = ['originalPhoto', 'officialMv', 'officialArt', 'authorized'] as const;

export function MediaRightsFields({
  value,
  onChange,
  scopeKey,
  locale = 'zh',
  authorName = '',
  documentTitle = '',
  disabled = false,
  readonlyGallery = false,
  showAltField = false,
  showSyncToGallery = true,
  compact = false,
}: {
  value: ArticleImage;
  onChange: (next: ArticleImage) => void;
  scopeKey: string;
  locale?: string;
  authorName?: string;
  documentTitle?: string;
  disabled?: boolean;
  readonlyGallery?: boolean;
  showAltField?: boolean;
  showSyncToGallery?: boolean;
  compact?: boolean;
}) {
  const copy = useMemo(() => mediaPresetCopy(locale), [locale]);
  const lastSaved = useMemo(() => loadLastMediaRights(scopeKey), [scopeKey, value.author, value.sourceTitle, value.rightsBasis]);
  const missing = useMemo(() => missingMediaRefFields(value, { locale }), [value, locale]);
  const missingLabels = useMemo(() => formatMissingMediaFields(missing, locale), [missing, locale]);
  const isLocked = disabled || readonlyGallery;

  const patch = (partial: Partial<ArticleImage>) => {
    const next: ArticleImage = { ...value, ...partial };
    onChange(next);
    if (!readonlyGallery && (next.author || next.sourceTitle || next.rightsBasis)) {
      rememberLastMediaRights(scopeKey, next);
    }
  };

  const applyPreset = (presetId: (typeof PRESET_IDS)[number]) => {
    const preset = buildMediaRightsPreset(presetId, { locale, authorName, documentTitle });
    patch(preset);
  };

  const applyLastMemory = () => {
    if (!lastSaved) return;
    patch({
      author: lastSaved.author || value.author,
      sourceTitle: lastSaved.sourceTitle || value.sourceTitle,
      sourceUrl: lastSaved.sourceUrl || value.sourceUrl,
      rightsBasis: lastSaved.rightsBasis || value.rightsBasis,
      rightsEvidence: lastSaved.rightsEvidence || value.rightsEvidence,
    });
  };

  return (
    <div className="wiki-media-rights" data-compact={compact || undefined}>
      <div className="wiki-media-rights-status">
        {readonlyGallery ? (
          <Badge variant="secondary" className="gap-1">
            <CheckCircle2 className="size-3.5 text-sky-500" />
            公共图库复用 · 已自动继承已审版权信息
          </Badge>
        ) : missing.length === 0 ? (
          <Badge variant="secondary" className="gap-1">
            <CheckCircle2 className="size-3.5 text-emerald-500" />
            来源与使用依据已完备
          </Badge>
        ) : (
          <Badge variant="outline" className="gap-1 border-amber-500/50 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="size-3.5" />
            待补齐：{missingLabels.join('、')}
          </Badge>
        )}
      </div>

      {!isLocked ? (
        <div className="wiki-media-presets" role="group" aria-label="快速来源模板">
          <span className="wiki-media-presets-label">
            <Sparkles className="size-3.5" aria-hidden="true" />
            一键场景预设
          </span>
          <div className="wiki-media-presets-list">
            {PRESET_IDS.map((presetId) => (
              <Button
                key={presetId}
                type="button"
                size="xs"
                variant="outline"
                onClick={() => applyPreset(presetId)}
              >
                {(copy as any)[presetId]?.label || presetId}
              </Button>
            ))}
            {lastSaved ? (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={applyLastMemory}
              >
                <History className="size-3" data-icon="inline-start" />
                沿用本稿上次来源
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <FieldGroup>
        {showAltField ? (
          <TextField
            label="图片内容描述（alt）"
            required
            value={value.alt || ''}
            onChange={(alt) => patch({ alt })}
            disabled={disabled}
            placeholder="简洁描述画面内容，例如：花譜 4th ONE-MAN LIVE 现场舞台照"
          />
        ) : null}
        <div className={compact ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3'}>
          <TextField
            label="作者 / 权利人"
            required
            value={value.author || ''}
            onChange={(author) => patch({ author })}
            disabled={isLocked}
            placeholder="例如 KAMITSUBAKI STUDIO 或本人署名"
          />
          <TextField
            label="来源名称"
            required
            value={value.sourceTitle || ''}
            onChange={(sourceTitle) => patch({ sourceTitle })}
            disabled={isLocked}
            placeholder="例如官方 MV 画面、官方公告、本人摄影"
          />
        </div>
        <div className={compact ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-3'}>
          <ChoiceField
            label="图片使用依据"
            required
            value={value.rightsBasis || ''}
            onChange={(rightsBasis) => patch({ rightsBasis })}
            disabled={isLocked}
            options={[
              ['', '请选择使用依据'],
              ['official', '官方公开素材'],
              ['original', '本人原创 / 现场拍摄'],
              ['authorized', '已获得作者授权'],
            ]}
          />
          <TextField
            label={value.rightsBasis === 'official' ? '原始来源链接' : '原始来源链接（可选）'}
            required={value.rightsBasis === 'official'}
            value={value.sourceUrl || ''}
            onChange={(sourceUrl) => patch({ sourceUrl })}
            disabled={isLocked}
            placeholder="https://…"
          />
        </div>
        {!readonlyGallery && value.rightsBasis === 'authorized' ? (
          <TextField
            label="授权说明"
            required
            value={value.rightsEvidence || ''}
            onChange={(rightsEvidence) => patch({ rightsEvidence })}
            disabled={disabled}
            multiline
            placeholder="说明授权人、授权方式及允许使用的范围（仅供审核核对，不对外展示）。"
          />
        ) : null}
        {showSyncToGallery && !readonlyGallery ? (
          <Field>
            <label className="wiki-boolean-control cursor-pointer">
              <input
                type="checkbox"
                className="wiki-checkbox workspace-control"
                data-ui-kit
                checked={Boolean(value.syncToGallery)}
                disabled={disabled}
                onChange={(event) => patch({ syncToGallery: event.target.checked })}
              />
              <FieldLabel className="cursor-pointer">过审后同步收录进公共图库（默认不勾选）</FieldLabel>
            </label>
            <FieldDescription>
              仅推荐为高清官方宣传图、立绘、海报或完整现场摄影勾选；零碎截图、局部裁图或说明配图请保持不勾选，避免污染公共图库。
            </FieldDescription>
          </Field>
        ) : null}
      </FieldGroup>
    </div>
  );
}
