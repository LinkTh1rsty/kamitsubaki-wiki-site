import { useMemo } from 'react';
import { Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import { documentTemplates, type DocumentTemplateType } from '@/lib/document-templates';
import { isValidEntityId, slugifyEntityId, type WikiMetadata } from '@/lib/wiki-document';
import { newDraft } from '../../../../src/lib/visualEditor.mjs';
import { collectionByType } from '../../../../src/lib/contentLayout.mjs';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { EntityTypeIcon } from './brand-assets';
import { HelpTip } from './help-tip';

const ENTITY_URL_SEGMENTS: Record<string, string> = {
  'virtual-avatar': 'artists',
  person: 'people',
  unit: 'units',
  'software-voice': 'isotopes',
  'work-track': 'songs',
  'work-release': 'releases',
  project: 'projects',
  organization: 'organizations',
  'live-event': 'lives',
  'lore-concept': 'lore',
};

const LOCALE_OPTIONS: [string, string][] = [
  ['zh', '简体中文'],
  ['ja', '日本語'],
  ['en', 'English'],
];

/**
 * Pixel-aligned inline setup bar shown above the title when drafting a new entry.
 * Uses unified Select primitives and a single horizontal centerline so type, language,
 * and permanent ID align crisply without native select baseline drift.
 */
export function NewEntryStrip({
  metadata,
  onChange,
}: {
  metadata: WikiMetadata;
  onChange: (next: WikiMetadata) => void;
}) {
  const currentType = String(metadata.entityType || 'project') as DocumentTemplateType;
  const currentLocale = String(metadata.locale || 'zh');
  const currentId = String(metadata.id || '');
  const idValid = Boolean(currentId) && isValidEntityId(currentId);

  const suggestedSlug = useMemo(() => {
    const raw = String(metadata.romanizedName || metadata.romanizedTitle || metadata.name || metadata.title || '');
    const slug = slugifyEntityId(raw);
    return slug && isValidEntityId(slug) && slug !== currentId ? slug : '';
  }, [metadata.romanizedName, metadata.romanizedTitle, metadata.name, metadata.title, currentId]);

  const entryTemplates = useMemo(
    () => documentTemplates.filter((item) => item.type !== 'editorial-article'),
    [],
  );

  const switchType = (nextType: string) => {
    const template = newDraft((collectionByType as Record<string, string>)[nextType], currentLocale).meta as WikiMetadata;
    const next: WikiMetadata = { ...template, ...metadata, entityType: nextType };
    const previousTemplate = newDraft(
      (collectionByType as Record<string, string>)[currentType] || 'projects',
      currentLocale,
    ).meta as WikiMetadata;
    for (const key of Object.keys(previousTemplate)) {
      if (!(key in template) && JSON.stringify(metadata[key]) === JSON.stringify(previousTemplate[key])) {
        delete next[key];
      }
    }
    const title = metadata.name || metadata.title || '';
    const romanized = metadata.romanizedName || metadata.romanizedTitle || '';
    if (template.name !== undefined) {
      next.name = title;
      delete next.title;
      if (romanized) next.romanizedName = romanized;
      delete next.romanizedTitle;
    } else {
      next.title = title;
      delete next.name;
      if (romanized) next.romanizedTitle = romanized;
      delete next.romanizedName;
    }
    onChange(next);
  };

  return (
    <div className="wiki-new-entry-strip" role="region" aria-label="新建词条基础设置">
      <div className="wiki-new-entry-controls">
        <div className="wiki-strip-cell wiki-strip-cell--select">
          <span className="wiki-strip-label">类型</span>
          <span className="wiki-strip-divider" aria-hidden="true" />
          <Select value={currentType} onValueChange={switchType}>
            <SelectTrigger aria-label="词条类型" className="wiki-strip-select-trigger">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <EntityTypeIcon type={currentType} className="size-3.5 shrink-0 opacity-75" />
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {entryTemplates.map((tpl) => (
                  <SelectItem key={tpl.type} value={tpl.type}>
                    {tpl.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="wiki-strip-cell wiki-strip-cell--select">
          <span className="wiki-strip-label">语言</span>
          <span className="wiki-strip-divider" aria-hidden="true" />
          <Select value={currentLocale} onValueChange={(locale) => onChange({ ...metadata, locale })}>
            <SelectTrigger aria-label="写作语言" className="wiki-strip-select-trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {LOCALE_OPTIONS.map(([code, label]) => (
                  <SelectItem key={code} value={code}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <label className="wiki-strip-cell wiki-strip-cell--slug" data-valid={idValid || undefined}>
          <span className="wiki-strip-label inline-flex items-center gap-1">
            <span>永久 ID</span>
            <HelpTip
              label="永久 ID（决定词条网址）"
              text="决定词条公开网址与站内引用链接的唯一短标识，跨中/日/英共用。示例：花譜 → kaf、V.W.P → v-w-p、不可解 → fukakai。仅允许小写英文、数字和短横线（-）。"
            />
          </span>
          <span className="wiki-strip-divider" aria-hidden="true" />
          <input
            type="text"
            aria-label="永久 URL 标识"
            value={currentId}
            placeholder="例如 kaf、v-w-p（决定网址）"
            onChange={(event) =>
              onChange({
                ...metadata,
                id: event.target.value.toLowerCase().replace(/\s+/g, '-'),
              })
            }
          />
          {idValid ? (
            <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0" aria-label="标识有效" />
          ) : currentId ? (
            <AlertCircle className="size-3.5 text-amber-500 shrink-0" aria-label="格式待修正" />
          ) : null}
        </label>

        {suggestedSlug ? (
          <button
            type="button"
            className="wiki-strip-suggest"
            onClick={() => onChange({ ...metadata, id: suggestedSlug })}
            title="根据标题或罗马字自动填充规范 URL 标识"
          >
            <Sparkles className="size-3" aria-hidden="true" />
            <span>建议：{suggestedSlug}</span>
          </button>
        ) : null}
      </div>
      <div className="wiki-strip-url-hint">
        <span className="wiki-strip-url-preview">
          网址预览：
          <code>
            /{currentLocale}/{ENTITY_URL_SEGMENTS[currentType] || 'entries'}/
            <strong>{currentId || 'your-id'}</strong>
          </code>
        </span>
        <span className="wiki-strip-url-examples">示例：花譜 → kaf · V.W.P → v-w-p · 不可解 → fukakai</span>
      </div>
    </div>
  );
}
