import { HelpTip } from './help-tip';
import { workbenchText as t } from '@/lib/workbench-copy';
import { metadataChoiceLabel } from '@/lib/metadata-choice-labels';
import { useContext, useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Images,
  Library,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  metadataChoices,
  metadataDefault,
  metadataLabel,
  metadataOptions,
  newMetadataItem,
  nestedMetadataDefault,
  nestedMetadataOptions,
} from '../../../../src/lib/editorMetadata.mjs';
import { EntityPicker, CatalogContext } from './entity-picker';
import { Button } from '@/components/ui/button';
import { FieldGroup, Field, FieldLabel, FieldDescription, FieldSet } from '@/components/ui/field';
import { TextField, ChoiceField, FieldHeader } from './form-fields';
import { ColorPickerField, normalizeHexColor } from './color-picker-field';
import { metadataGuide } from '@/lib/metadata-guide';
import { metadataFieldRequired } from '@/lib/metadata-output';
import { PlatformBadgeIcon } from './brand-assets';
import { ImageUploadContext } from '@/lib/image-upload-context';
import { previewAssetUrl } from '@/lib/editor-host';
import { ImageUploader } from './image-uploader';
import { PublicGalleryPicker } from './public-gallery-picker';

const supplementalChoices: Record<string, string[]> = {
  'sources.type': ['official-site', 'official-account', 'press-release', 'interview', 'article', 'book', 'video', 'other'],
  'officialLinks.platform': ['official-site', 'youtube', 'bilibili', 'x', 'instagram', 'spotify', 'apple-music', 'netease', 'qq-music'],
  'media.platform': ['youtube', 'bilibili', 'spotify', 'apple-music', 'netease', 'qq-music'],
  'media.type': ['music-video', 'live', 'audio', 'other'],
  'performers.role': ['lead-vocal', 'guest-vocal', 'chorus'],
  'credits.role': ['lyricist', 'composer', 'arranger', 'producer', 'mixer', 'illustrator', 'visual-director', 'scenario-writer'],
};

/** Preset fields that also accept arbitrary user-defined custom values (schema allows free text). */
const CUSTOMIZABLE_CHOICE_PATHS = new Set([
  'relations.type',
  'credits.role',
  'performers.role',
  'sources.type',
  'officialLinks.platform',
  'media.platform',
  'media.type',
  'lyricsSources.provider',
  'presentation.morphing.slot',
]);

const CUSTOM_CHOICE_PLACEHOLDERS: Record<string, string> = {
  'relations.type': '输入自定义关系，如：舞台合作 / 前身企划',
  'credits.role': '输入自定义职责，如：导演 / 母带 / 服装设计',
  'performers.role': '输入自定义职责，如：合唱 / 朗诵 / 演奏',
  'sources.type': '输入自定义来源类型，如：场刊 / 直播回放',
  'officialLinks.platform': '输入自定义平台名，如：niconico / 微博 / Fanbox',
  'media.platform': '输入自定义平台名，如：niconico / SoundCloud',
  'media.type': '输入自定义媒体类型，如：试听 / 预告 PV',
  'lyricsSources.provider': '输入自定义来源类型',
  'presentation.morphing.slot': '输入自定义形态类型',
};

const CUSTOMIZABLE_ARRAY_FIELDS = new Set(['roles']);

const PROTECTED_ROOT_KEYS = new Set(['schemaVersion', 'id', 'locale', 'entityType', 'name', 'title']);

const labels: Record<string, string> = {
  id: '永久 ID',
  schemaVersion: '数据版本',
  locale: '语言',
  entityType: '词条类型',
  name: '名称',
  title: '标题',
  romanizedName: '罗马字名称',
  romanizedTitle: '罗马字标题',
  summary: '简介',
  aliases: '别名',
  tags: '标签',
  sources: '资料来源',
  relations: '关联词条',
  affiliations: '所属组织',
  officialLinks: '官方链接',
  presentation: '展示设置',
  seo: '搜索设置',
  lifecycle: '活动信息',
  roles: '身份',
  credits: '制作人员',
  performers: '表演者',
  tracks: '曲目',
  releaseDate: '发行日期',
  duration: '时长',
  image: '图片',
  badge: '标记',
  sortOrder: '排序',
  theme: '主题',
  label: '名称',
  url: '链接',
  type: '关系类型',
  target: '关联词条',
  entity: '站内词条',
  role: '职责',
  creditedName: '署名',
  activity: '活动状态',
  startedAt: '开始日期',
  endedAt: '结束日期',
  current: '当前所属',
  organization: '组织',
  keywords: '关键词',
  author: '作者',
  publishDate: '发布日期',
  relatedEntities: '相关词条',
  articleCategory: '文章分类',
  number: '曲序',
  voiceSources: '声源',
  engines: '声音引擎',
};

const normalized = (path: string) =>
  path
    .split('.')
    .filter((key) => !/^\d+$/.test(key))
    .join('.');
const segments = (path: string) =>
  path
    .split('.')
    .filter(Boolean)
    .map((key) => (/^\d+$/.test(key) ? Number(key) : key));
const actionLabel = (label: string) => label.replace(/\s*·\s*必填$/, '').trim();
const visibleOptionalFields: Record<string, string[]> = {
  'virtual-avatar': ['romanizedName', 'aliases', 'roles', 'lifecycle', 'affiliations', 'officialLinks', 'relations', 'sources', 'presentation'],
  person: ['romanizedName', 'aliases', 'roles', 'lifecycle', 'affiliations', 'officialLinks', 'relations', 'sources', 'presentation'],
  unit: ['romanizedName', 'aliases', 'roles', 'lifecycle', 'affiliations', 'officialLinks', 'relations', 'sources', 'presentation'],
  'software-voice': ['romanizedName', 'aliases', 'voiceEngines', 'roles', 'lifecycle', 'affiliations', 'commercialLicense', 'officialLinks', 'relations', 'sources', 'presentation'],
  'work-track': ['romanizedTitle', 'aliases', 'releaseDate', 'duration', 'performers', 'credits', 'genres', 'media', 'lyricsSources', 'officialLinks', 'relations', 'sources', 'presentation'],
  'work-release': ['romanizedTitle', 'aliases', 'releaseType', 'releaseDate', 'primaryArtist', 'label', 'catalogNumber', 'tracks', 'editions', 'officialLinks', 'relations', 'sources', 'presentation'],
  project: ['romanizedTitle', 'aliases', 'status', 'releaseDate', 'subProjects', 'officialLinks', 'relations', 'sources', 'presentation'],
  organization: ['romanizedName', 'aliases', 'orgType', 'parentOrg', 'officialLinks', 'relations', 'sources', 'presentation'],
  'live-event': ['romanizedTitle', 'aliases', 'eventType', 'dateRange', 'venue', 'headliners', 'guestPerformers', 'organizer', 'setlist', 'officialLinks', 'relations', 'sources', 'presentation'],
  'lore-concept': ['romanizedName', 'aliases', 'loreCategory', 'belongToUniverse', 'officialLinks', 'relations', 'sources', 'presentation'],
};

function fieldLabel(key: string, _meta: Record<string, any>) {
  const label = labels[key] || metadataLabel(key, 'zh');
  return label === key && /^[a-zA-Z]/.test(key) ? '兼容属性（' + key + '）' : label;
}

function matchesFilter(
  key: string,
  fieldPath: string,
  entry: unknown,
  meta: Record<string, any>,
  filterQuery: string,
): boolean {
  const q = filterQuery.trim().toLowerCase();
  if (!q) return true;
  const guide = metadataGuide(fieldPath);
  const label = (guide.label || fieldLabel(key, meta) || '').toLowerCase();
  const desc = (guide.description || '').toLowerCase();
  if (label.includes(q) || desc.includes(q) || key.toLowerCase().includes(q) || fieldPath.toLowerCase().includes(q)) {
    return true;
  }
  if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    return Object.entries(entry).some(([subKey, subVal]) =>
      matchesFilter(subKey, `${fieldPath}.${subKey}`, subVal, meta, q),
    );
  }
  return false;
}

function summarizeArrayItem(
  name: string,
  item: any,
  index: number,
  resolveEntity: (id: string) => string | undefined,
): { title: string; subtitle?: string; badge?: string; platform?: string; url?: string; colorSwatch?: string } {
  if (!item || typeof item !== 'object') {
    return { title: String(item || `第 ${index + 1} 项`) };
  }
  if (name === 'palette') {
    const colorHex = normalizeHexColor(String(item.value || '')) || undefined;
    const title = item.name || item.label || colorHex?.toUpperCase() || `色板 #${index + 1}`;
    const subtitle = item.value ? String(item.value).toUpperCase() : undefined;
    return { title, subtitle, colorSwatch: colorHex };
  }
  if (name === 'officialLinks') {
    const platform = item.platform || '';
    const title = item.label || (platform ? metadataChoiceLabel(platform) : '') || item.url || `官方链接 #${index + 1}`;
    const subtitle = item.url ? String(item.url).replace(/^https?:\/\//, '').slice(0, 40) : undefined;
    return { title, subtitle, platform, url: item.url };
  }
  if (name === 'media') {
    const platform = item.platform || '';
    const title = item.title || (platform ? metadataChoiceLabel(platform) : `媒体 #${index + 1}`);
    const subtitle = item.type ? metadataChoiceLabel(item.type) : item.url;
    return { title, subtitle, platform, url: item.url };
  }
  if (name === 'sources' || name === 'lyricsSources') {
    const title = item.title || item.label || item.url || `来源 #${index + 1}`;
    const subtitle =
      [item.publisher, item.publishedAt || item.checkedAt].filter(Boolean).join(' · ') ||
      (item.url ? String(item.url).replace(/^https?:\/\//, '').slice(0, 36) : undefined);
    return { title, subtitle, url: item.url };
  }
  if (name === 'affiliations') {
    const orgTitle = resolveEntity(item.organization) || item.organization || `组织 #${index + 1}`;
    const dates = [item.startDate, item.endDate].filter(Boolean).join(' – ');
    const subtitle = [item.type, dates].filter(Boolean).join(' · ') || undefined;
    const badge = item.current === false ? '历史' : '当前';
    return { title: orgTitle, subtitle, badge };
  }
  if (name === 'relations') {
    const targetTitle = resolveEntity(item.target) || item.target || `关联词条 #${index + 1}`;
    const typeText = item.type ? metadataChoiceLabel(item.type) : '';
    const dates = [item.startDate, item.endDate].filter(Boolean).join(' – ');
    return { title: targetTitle, subtitle: dates || undefined, badge: typeText || undefined };
  }
  if (name === 'credits' || name === 'performers') {
    const person = item.name || resolveEntity(item.entity) || item.entity || `人员 #${index + 1}`;
    const roleText = item.role ? metadataChoiceLabel(item.role) : undefined;
    return { title: person, badge: roleText };
  }
  if (name === 'tracks' || name === 'setlist') {
    const num = item.number != null ? String(item.number).padStart(2, '0') : String(index + 1).padStart(2, '0');
    const songTitle = item.title || resolveEntity(item.songId) || item.songId || `未命名曲目`;
    const subtitle = [item.artist, item.duration].filter(Boolean).join(' · ') || undefined;
    return { title: `${num} · ${songTitle}`, subtitle };
  }
  if (name === 'voiceEngines') {
    return { title: item.engine || `声库引擎 #${index + 1}`, subtitle: item.releaseDate || undefined };
  }
  const firstVal = Object.values(item).find((v) => typeof v === 'string' && v.trim());
  return { title: firstVal ? String(firstVal).slice(0, 42) : `第 ${index + 1} 项` };
}

export function MetadataFields({
  value,
  onChange,
  locked = false,
  path = '',
  rootMeta,
  omit = [],
  include,
  filterQuery = '',
  documentImages,
}: {
  value: Record<string, any>;
  onChange: (value: any) => void;
  locked?: boolean;
  path?: string;
  rootMeta?: Record<string, any>;
  omit?: string[];
  include?: string[];
  filterQuery?: string;
  documentImages?: { url: string; label: string }[];
}) {
  const meta = rootMeta || value;
  const exposed =
    path === 'presentation'
      ? ['image']
      : path === 'lifecycle'
        ? ['startedAt']
        : path === 'dateRange'
          ? ['start', 'end']
          : path === 'venue'
            ? ['name', 'city', 'country', 'isVirtual']
            : path === 'commercialLicense'
              ? ['summary', 'url']
              : normalized(path) === 'affiliations'
                ? ['startDate', ...(value.current === false ? ['endDate', 'endReason'] : [])]
                : !path
                  ? [...(visibleOptionalFields[meta.entityType] || []), 'sources', 'officialLinks', 'relations', 'aliases', 'presentation']
                  : [];
  const displayed = { ...value };
  for (const key of exposed) {
    if (!(key in value) && !omit.includes(key) && (!include || include.includes(key))) {
      if (!path && key === 'presentation') {
        displayed[key] = { image: '' };
        continue;
      }
      if (!path && key === 'lifecycle') {
        displayed[key] = { activity: 'unknown' };
        continue;
      }
      if (!path && key === 'commercialLicense') {
        displayed[key] = { summary: '' };
        continue;
      }
      const initial = path ? nestedMetadataDefault(segments(path), key) : metadataDefault(key, meta);
      displayed[key] = Array.isArray(initial) ? [] : key === 'endReason' ? '' : (initial ?? '');
    }
  }
  const missing = (
    path
      ? nestedMetadataOptions(segments(path), displayed)
      : metadataOptions(meta.artistId ? 'songs' : 'artists', meta).filter((key) => !(key in displayed) && !omit.includes(key))
  ).filter((key: string) => !include || include.includes(key));

  const visibleEntries = Object.entries(displayed).filter(([key, entry]) => {
    if (omit.includes(key)) return false;
    if (include && !include.includes(key)) return false;
    const fieldPath = path ? path + '.' + key : key;
    return matchesFilter(key, fieldPath, entry, meta, filterQuery);
  });

  return (
    <FieldGroup className="wiki-meta-field-group">
      {visibleEntries.map(([key, entry]) => {
        const fieldPath = path ? path + '.' + key : key;
        const required = metadataFieldRequired(fieldPath, meta);
        // Any non-required, non-protected field actually present on `value` can be removed cleanly!
        const removable = key in value && !required && !(!path && PROTECTED_ROOT_KEYS.has(key));
        const handleRemove = removable
          ? () => {
              const next = { ...value };
              delete next[key];
              onChange(next);
            }
          : undefined;

        // Required object groups (like `lifecycle` / `dateRange`) cannot be deleted from schema,
        // so provide a crisp one-click Reset action whenever the group has non-default values.
        const handleReset =
          required && !removable && entry && typeof entry === 'object' && !Array.isArray(entry)
            ? fieldPath === 'lifecycle' &&
              (entry.activity !== 'unknown' || Object.keys(entry).some((k) => k !== 'activity'))
              ? () => onChange({ ...value, [key]: { activity: 'unknown' } })
              : fieldPath === 'dateRange' && (entry.start || entry.end)
                ? () => onChange({ ...value, [key]: { start: '' } })
                : undefined
            : undefined;

        return (
          <div
            key={key}
            className="wiki-metadata-field"
            data-meta-field={fieldPath}
            data-removable={removable || undefined}
          >
            <MetadataValue
              name={key}
              path={fieldPath}
              value={entry}
              rootMeta={meta}
              required={required}
              disabled={!path && (key === 'schemaVersion' || (locked && ['id', 'locale', 'entityType'].includes(key)))}
              onChange={(next) => onChange({ ...value, [key]: next })}
              onRemove={handleRemove}
              onReset={handleReset}
              filterQuery={filterQuery}
              documentImages={documentImages}
            />
          </div>
        );
      })}
      {missing.length > 0 && !filterQuery.trim() ? (
        <div className="wiki-meta-quick-add-row" role="group" aria-label={path ? t('可补充字段') : t('可补充属性')}>
          {(missing.length <= 5 ? missing : missing.slice(0, 4)).map((key) => {
            const addLabel = metadataGuide(path ? path + '.' + key : key).label || fieldLabel(key, meta);
            return (
              <Button
                key={key}
                type="button"
                variant="outline"
                size="xs"
                className="wiki-meta-add-btn"
                onClick={() =>
                  onChange({
                    ...value,
                    [key]: (path ? nestedMetadataDefault(segments(path), key) : metadataDefault(key, meta)) ?? '',
                  })
                }
              >
                <Plus className="size-3" data-icon="inline-start" />
                <span>{addLabel}</span>
              </Button>
            );
          })}
          {missing.length > 5 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="xs" className="wiki-meta-add-btn">
                  <Plus className="size-3" data-icon="inline-start" />
                  <span>更多 ({missing.length - 4})</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuGroup>
                  {missing.slice(4).map((key) => (
                    <DropdownMenuItem
                      key={key}
                      onSelect={() =>
                        onChange({
                          ...value,
                          [key]: (path ? nestedMetadataDefault(segments(path), key) : metadataDefault(key, meta)) ?? '',
                        })
                      }
                    >
                      {metadataGuide(path ? path + '.' + key : key).label || fieldLabel(key, meta)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </FieldGroup>
  );
}

function MetadataValue({
  name,
  path,
  value,
  onChange,
  onRemove,
  onReset,
  disabled,
  required = false,
  rootMeta,
  filterQuery = '',
  documentImages,
}: {
  rootMeta: Record<string, any>;
  name: string;
  path: string;
  value: any;
  onChange: (value: any) => void;
  onRemove?: () => void;
  onReset?: () => void;
  disabled?: boolean;
  required?: boolean;
  filterQuery?: string;
  documentImages?: { url: string; label: string }[];
}) {
  const guide = metadataGuide(path);
  const label =
    guide.label ||
    (name === 'type' && path.startsWith('sources.')
      ? t('来源类型')
      : name === 'type' && path.startsWith('media.')
        ? t('媒体类型')
        : name === 'name' && path.startsWith('credits.')
          ? t('署名')
          : fieldLabel(name, rootMeta));

  const showRequired = typeof value !== 'boolean' && required;
  const choices =
    supplementalChoices[normalized(path)] ||
    (metadataChoices as Record<string, string[]>)[normalized(path)] ||
    (metadataChoices as Record<string, string[]>)[name];

  // Visual Cover Image Card for presentation.image or top-level image
  if (path === 'presentation.image' || (!path.includes('.') && name === 'image')) {
    return (
      <CoverImageField
        label={label}
        value={String(value || '')}
        guide={guide}
        disabled={disabled}
        required={showRequired}
        onRemove={onRemove}
        documentImages={documentImages}
        onChange={onChange}
      />
    );
  }

  if (Array.isArray(value) && ['aliases', 'tags', 'genres', 'roles', 'keywords', 'additional', 'bonusItems'].includes(name)) {
    return (
      <StringArrayField
        label={label}
        guide={guide}
        value={value}
        choices={choices}
        allowCustom={CUSTOMIZABLE_ARRAY_FIELDS.has(name)}
        required={showRequired}
        onRemove={onRemove}
        onChange={onChange}
      />
    );
  }

  if (Array.isArray(value)) {
    return (
      <CollapsibleArrayField
        name={name}
        path={path}
        label={label}
        guide={guide}
        value={value}
        rootMeta={rootMeta}
        required={showRequired}
        onRemove={onRemove}
        onChange={onChange}
        documentImages={documentImages}
      />
    );
  }

  if (value && typeof value === 'object') {
    if (/\.\d+$/.test(path)) {
      return (
        <MetadataFields
          value={value}
          onChange={onChange}
          path={path}
          rootMeta={rootMeta}
          documentImages={documentImages}
        />
      );
    }

    const depth = path.split('.').filter(Boolean).length;
    return (
      <section className="wiki-meta-subcard" data-depth={depth} aria-label={label}>
        <div className="wiki-meta-subcard-head">
          <FieldHeader
            label={label}
            required={showRequired}
            description={guide.description}
            onRemove={onRemove}
            onReset={onReset}
            resetLabel={path === 'lifecycle' ? '此分组为必填资料，点击重置为“未确认”并清空日期' : undefined}
          />
        </div>
        <div className="wiki-meta-subcard-body">
          <MetadataFields
            value={value}
            onChange={onChange}
            path={path}
            rootMeta={rootMeta}
            filterQuery={filterQuery}
            documentImages={documentImages}
          />
        </div>
      </section>
    );
  }

  if (typeof value === 'boolean') {
    return (
      <BooleanMetadataField
        label={label}
        guide={guide}
        value={value}
        disabled={disabled}
        onRemove={onRemove}
        onChange={onChange}
      />
    );
  }

  if (
    [
      'entity',
      'target',
      'organization',
      'songId',
      'primaryArtist',
      'voiceSource',
      'parentOrg',
      'headliners',
      'guestPerformers',
      'relatedEntities',
      'organizer',
      'belongToUniverse',
    ].includes(name) ||
    (path === 'label' && rootMeta.entityType === 'work-release') ||
    path === 'classification.group'
  ) {
    return (
      <EntityPicker
        label={label}
        value={value || ''}
        onChange={onChange}
        description={guide.description}
        required={showRequired}
        onRemove={onRemove}
        entityTypes={
          name === 'relatedEntities'
            ? ['person', 'virtual-avatar', 'unit', 'software-voice', 'work-track', 'work-release', 'project', 'organization', 'live-event', 'lore-concept']
            : name === 'songId'
              ? ['work-track']
              : path === 'affiliations.organization' || (path.startsWith('affiliations.') && name === 'organization')
                ? ['organization', 'unit']
                : path === 'classification.group'
                  ? ['unit']
                  : ['organization', 'parentOrg', 'organizer', 'label'].includes(name)
                    ? ['organization']
                    : name === 'primaryArtist' || (path.startsWith('performers.') && name === 'entity')
                      ? ['person', 'virtual-avatar', 'unit', 'software-voice']
                      : undefined
        }
      />
    );
  }

  if (choices) {
    const normPath = normalized(path);
    const allowCustom = CUSTOMIZABLE_CHOICE_PATHS.has(normPath);
    const baseOptions = allowCustom
      ? choices
      : [...new Set([...choices, ...(value && !choices.includes(value) ? [String(value)] : [])])];
    return (
      <ChoiceField
        label={label}
        value={String(value || '')}
        disabled={disabled}
        required={showRequired}
        onRemove={onRemove}
        onChange={onChange}
        description={guide.description}
        allowCustom={allowCustom}
        customPlaceholder={CUSTOM_CHOICE_PLACEHOLDERS[normPath]}
        options={baseOptions.map((key) => [
          key,
          normPath === 'affiliations.endReason'
            ? ({ independent: '转为独立活动', completed: '合约 / 活动结束', transferred: '转到其他组织' } as Record<string, string>)[key] ||
              metadataChoiceLabel(key)
            : metadataChoiceLabel(key),
        ])}
      />
    );
  }

  if (typeof value === 'number') {
    return (
      <NumericMetadataField
        label={label}
        value={value}
        disabled={disabled}
        required={showRequired}
        onRemove={onRemove}
        description={guide.description}
        placeholder={guide.placeholder}
        onChange={onChange}
      />
    );
  }

  if (['accentColor', 'mutedColor', 'surfaceColor', 'highlightColor'].includes(name) || (name === 'value' && path.includes('.palette.'))) {
    return (
      <ColorPickerField
        label={label}
        value={value || ''}
        onChange={onChange}
        description={guide.description}
        placeholder={guide.placeholder || '#f29ac2'}
        required={showRequired}
        onRemove={onRemove}
      />
    );
  }

  return (
    <TextField
      label={label}
      value={value == null ? '' : String(value)}
      multiline={name === 'summary'}
      disabled={disabled}
      required={showRequired}
      onRemove={onRemove}
      description={guide.description}
      placeholder={guide.placeholder}
      onChange={onChange}
    />
  );
}

/** Visual Cover Image Card with direct upload, public gallery reuse, and in-doc image picker. */
function CoverImageField({
  label,
  value,
  guide,
  disabled,
  required,
  onRemove,
  documentImages = [],
  onChange,
}: {
  label: string;
  value: string;
  guide: ReturnType<typeof metadataGuide>;
  disabled?: boolean;
  required?: boolean;
  onRemove?: () => void;
  documentImages?: { url: string; label: string }[];
  onChange: (next: string) => void;
}) {
  const id = useId();
  const scope = useContext(ImageUploadContext);
  const [panel, setPanel] = useState<'none' | 'upload' | 'gallery'>('none');
  const [busy, setBusy] = useState(false);
  const [imgError, setImgError] = useState(false);

  const resolvedSrc = value ? previewAssetUrl(value) : '';
  const bodyChoices = documentImages.filter((item) => item.url && item.url !== value);

  return (
    <Field>
      <FieldHeader
        label={label}
        htmlFor={id}
        required={required}
        description={guide.description}
        onRemove={onRemove}
      />

      <div className="wiki-cover-card">
        <div className="wiki-cover-preview">
          {resolvedSrc && !imgError ? (
            <img
              src={resolvedSrc}
              alt="封面预览"
              onError={() => setImgError(true)}
              onLoad={() => setImgError(false)}
            />
          ) : (
            <div className="wiki-cover-placeholder">
              <ImageIcon className="size-5 opacity-45" aria-hidden="true" />
              <span>{value ? '封面预览暂不可加载' : '尚未设置词条封面'}</span>
            </div>
          )}
        </div>

        <div className="wiki-cover-actions">
          <Button
            type="button"
            size="xs"
            variant={panel === 'upload' ? 'secondary' : 'outline'}
            disabled={disabled || busy || !scope}
            onClick={() => setPanel((prev) => (prev === 'upload' ? 'none' : 'upload'))}
          >
            <Upload className="size-3" data-icon="inline-start" />
            {t('上传封面')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={panel === 'gallery' ? 'secondary' : 'outline'}
            disabled={disabled}
            onClick={() => setPanel((prev) => (prev === 'gallery' ? 'none' : 'gallery'))}
          >
            <Library className="size-3" data-icon="inline-start" />
            公共图库
          </Button>
          {bodyChoices.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="xs" variant="outline" disabled={disabled}>
                  <Images className="size-3" data-icon="inline-start" />
                  本文配图
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-48 max-w-64">
                <DropdownMenuGroup>
                  {bodyChoices.map((img, i) => (
                    <DropdownMenuItem
                      key={`${img.url}:${i}`}
                      onSelect={() => {
                        setImgError(false);
                        onChange(img.url);
                        setPanel('none');
                      }}
                    >
                      <ImageIcon className="size-3.5 shrink-0" />
                      <span className="truncate">{img.label}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {value ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="ml-auto text-muted-foreground hover:text-destructive"
              disabled={disabled}
              aria-label="清空封面图"
              onClick={() => {
                setImgError(false);
                onChange('');
              }}
            >
              <Trash2 className="size-3" />
            </Button>
          ) : null}
        </div>

        {panel === 'upload' ? (
          <div className="wiki-cover-drawer">
            <ImageUploader
              source=""
              image={{
                alt: '',
                caption: '',
                author: '',
                sourceTitle: '',
                sourceUrl: '',
                rightsBasis: 'official',
                rightsEvidence: '',
              }}
              dark={false}
              currentUrl={value}
              onBusy={setBusy}
              onUploaded={(attachment) => {
                setImgError(false);
                onChange(attachment.url);
                setPanel('none');
              }}
            />
          </div>
        ) : null}

        {panel === 'gallery' ? (
          <div className="wiki-cover-drawer">
            <PublicGalleryPicker
              selectedUrl={value}
              onSelect={(picked) => {
                setImgError(false);
                scope?.remember({
                  url: picked.url,
                  alt: picked.alt,
                  source: picked.gallery.sourceUrl || picked.gallery.sourceTitle || '',
                  gallery: picked.gallery,
                });
                onChange(picked.url);
                setPanel('none');
              }}
            />
          </div>
        ) : null}

        <Input
          id={id}
          value={value}
          disabled={disabled}
          placeholder={guide.placeholder || '/images/cover.webp 或粘贴图片 URL'}
          className="h-8 text-xs font-mono"
          onChange={(event) => {
            setImgError(false);
            onChange(event.target.value);
          }}
        />
      </div>
      <FieldDescription className="sr-only">{guide.description}</FieldDescription>
    </Field>
  );
}

/** Semantic collapsible summary cards for list metadata (officialLinks, sources, tracks, credits, palette, etc.). */
function CollapsibleArrayField({
  name,
  path,
  label,
  guide,
  value,
  rootMeta,
  required,
  onRemove,
  onChange,
  documentImages,
}: {
  name: string;
  path: string;
  label: string;
  guide: ReturnType<typeof metadataGuide>;
  value: any[];
  rootMeta: Record<string, any>;
  required?: boolean;
  onRemove?: () => void;
  onChange: (next: any[]) => void;
  documentImages?: { url: string; label: string }[];
}) {
  const { entries, locale } = useContext(CatalogContext);
  const resolveEntity = (id: string) => {
    if (!id) return undefined;
    return (entries.find((e) => e.id === id && e.locale === locale) || entries.find((e) => e.id === id))?.title;
  };

  // Keep short lists (1 item) expanded by default; collapse longer lists into clean scannable cards.
  const [expandedSet, setExpandedSet] = useState<Record<number, boolean>>(
    (): Record<number, boolean> => (value.length === 1 ? { 0: true } : {}),
  );

  const toggleIndex = (idx: number) => {
    setExpandedSet((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const addItem = () => {
    const nextIndex = value.length;
    onChange([...value, newMetadataItem(path, value, rootMeta)]);
    setExpandedSet((prev) => ({ ...prev, [nextIndex]: true }));
  };

  const moveItem = (from: number, to: number) => {
    const next = [...value];
    [next[from], next[to]] = [next[to], next[from]];
    onChange(next);
    setExpandedSet((prev) => ({ ...prev, [from]: Boolean(prev[to]), [to]: Boolean(prev[from]) }));
  };

  const removeItem = (idx: number) => {
    onChange(value.filter((_, i) => i !== idx));
    setExpandedSet({});
  };

  const showPlatformIcon = name === 'officialLinks' || name === 'media' || name === 'sources';

  return (
    <FieldSet className="wiki-metadata-group">
      <FieldHeader
        asLegend
        label={label}
        required={required}
        description={guide.description}
        badge={value.length > 0 ? <span className="wiki-meta-list-count tabular-nums">{value.length} 项</span> : null}
        onRemove={onRemove}
      />
      <FieldDescription className="sr-only">{guide.description}</FieldDescription>

      {value.length > 0 ? (
        <div className="wiki-meta-card-stack">
          {value.map((item: any, index: number) => {
            const summary = summarizeArrayItem(name, item, index, resolveEntity);
            const isOpen = Boolean(expandedSet[index]);
            return (
              <section key={index} className="wiki-meta-card" data-open={isOpen || undefined}>
                <div className="wiki-meta-card-header">
                  <button
                    type="button"
                    className="wiki-meta-card-toggle"
                    aria-expanded={isOpen}
                    onClick={() => toggleIndex(index)}
                  >
                    {isOpen ? (
                      <ChevronDown className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
                    )}
                    {summary.colorSwatch ? (
                      <span
                        className="wiki-meta-card-color-dot"
                        style={{ backgroundColor: summary.colorSwatch }}
                        aria-hidden="true"
                      />
                    ) : showPlatformIcon ? (
                      <PlatformBadgeIcon
                        platform={summary.platform}
                        url={summary.url}
                        className="size-3.5 shrink-0 opacity-80"
                      />
                    ) : null}
                    <span className="wiki-meta-card-copy">
                      <strong className="truncate">{summary.title}</strong>
                      {summary.subtitle ? <small className="truncate">{summary.subtitle}</small> : null}
                    </span>
                    {summary.badge ? <span className="wiki-meta-card-badge">{summary.badge}</span> : null}
                  </button>

                  <div className="wiki-meta-card-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={index === 0}
                      aria-label={`上移${actionLabel(label)}第 ${index + 1} 项`}
                      onClick={() => moveItem(index, index - 1)}
                    >
                      <ArrowUp className="size-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={index === value.length - 1}
                      aria-label={`下移${actionLabel(label)}第 ${index + 1} 项`}
                      onClick={() => moveItem(index, index + 1)}
                    >
                      <ArrowDown className="size-3" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="hover:text-destructive"
                      aria-label={`删除${actionLabel(label)}第 ${index + 1} 项`}
                      onClick={() => removeItem(index)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>

                {isOpen ? (
                  <div className="wiki-meta-card-body">
                    <MetadataValue
                      name={name}
                      rootMeta={rootMeta}
                      path={path + '.' + index}
                      value={item}
                      documentImages={documentImages}
                      onChange={(next) => onChange(value.map((entry: any, key: number) => (key === index ? next : entry)))}
                    />
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : null}

      <Button type="button" variant="outline" size="xs" className="wiki-meta-add-btn" onClick={addItem}>
        <Plus className="size-3.5" data-icon="inline-start" />
        {t('添加')}
        {actionLabel(label)}
      </Button>
    </FieldSet>
  );
}

function BooleanMetadataField({
  label,
  guide,
  value,
  disabled,
  onRemove,
  onChange,
}: {
  label: string;
  guide: ReturnType<typeof metadataGuide>;
  value: boolean;
  disabled?: boolean;
  onRemove?: () => void;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <Field>
      <div className="wiki-boolean-control">
        <div className="wiki-boolean-main">
          <input
            id={id}
            type="checkbox"
            className="wiki-checkbox workspace-control"
            data-ui-kit
            checked={value}
            disabled={disabled}
            aria-describedby={id + '-help'}
            onChange={(event) => onChange(event.target.checked)}
          />
          <FieldLabel htmlFor={id} className="wiki-boolean-label">
            {label}
          </FieldLabel>
          {guide.description ? <HelpTip label={label} text={guide.description} /> : null}
        </div>
        {onRemove ? (
          <button
            type="button"
            className="wiki-field-remove-btn"
            aria-label={`移除${label}属性`}
            title={`移除${label}`}
            onClick={onRemove}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <FieldDescription className="sr-only" id={id + '-help'}>
        {guide.description}
      </FieldDescription>
    </Field>
  );
}

function StringArrayField({
  label,
  guide,
  value,
  choices,
  allowCustom = false,
  required,
  onRemove,
  onChange,
}: {
  label: string;
  guide: ReturnType<typeof metadataGuide>;
  value: string[];
  choices?: string[];
  allowCustom?: boolean;
  required?: boolean;
  onRemove?: () => void;
  onChange: (value: string[]) => void;
}) {
  const [input, setInput] = useState('');
  const append = (raw: string) => {
    const text = raw.trim();
    if (text && !value.includes(text)) onChange([...value, text]);
    setInput('');
  };
  return (
    <FieldSet className="wiki-metadata-string-list">
      <FieldHeader
        asLegend
        label={label}
        required={required}
        description={guide.description}
        badge={value.length > 0 ? <span className="wiki-meta-list-count tabular-nums">{value.length}</span> : null}
        onRemove={onRemove}
      />
      <FieldDescription className="sr-only">{guide.description}</FieldDescription>
      {value.length > 0 ? (
        <div className="wiki-tag-chip-list">
          {value.map((text, index) => {
            const display = choices ? metadataChoiceLabel(text) : text;
            return (
              <span key={text + index} className="wiki-tag-chip">
                <span className="truncate">{display}</span>
                <button
                  type="button"
                  className="wiki-tag-chip-del"
                  aria-label={`移除${actionLabel(label)} ${display}`}
                  onClick={() => onChange(value.filter((_value, key) => key !== index))}
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>
      ) : null}
      {choices && allowCustom ? (
        <div className="wiki-tag-hybrid-controls">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="wiki-tag-preset-trigger">
                <Plus className="size-3.5" data-icon="inline-start" />
                <span>预设</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 overflow-y-auto">
              <DropdownMenuGroup>
                {choices.map((choice) => (
                  <DropdownMenuItem key={choice} disabled={value.includes(choice)} onSelect={() => append(choice)}>
                    {metadataChoiceLabel(choice)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Input
            aria-label={`自定义添加${actionLabel(label)}`}
            placeholder={`或输入自定义${actionLabel(label)}，按 Enter`}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                append(input);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`添加自定义${actionLabel(label)}`}
            disabled={!input.trim()}
            onClick={() => append(input)}
          >
            {t('添加')}
          </Button>
        </div>
      ) : choices ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="xs" className="wiki-meta-add-btn">
              <Plus className="size-3.5" data-icon="inline-start" />
              {t('添加')}
              {actionLabel(label)}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-64 overflow-y-auto">
            <DropdownMenuGroup>
              {choices.map((choice) => (
                <DropdownMenuItem key={choice} disabled={value.includes(choice)} onSelect={() => append(choice)}>
                  {metadataChoiceLabel(choice)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <div className="wiki-tag-input-row">
          <Input
            aria-label={`添加${actionLabel(label)}`}
            placeholder={guide.placeholder || '输入后按 Enter 添加'}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                append(input);
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`添加${actionLabel(label)}内容`}
            disabled={!input.trim()}
            onClick={() => append(input)}
          >
            {t('添加')}
          </Button>
        </div>
      )}
    </FieldSet>
  );
}

function NumericMetadataField({
  label,
  value,
  disabled,
  required,
  onRemove,
  onChange,
  description,
  placeholder,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  required?: boolean;
  onRemove?: () => void;
  onChange: (value: number) => void;
  description?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [raw, setRaw] = useState(String(value));
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    setPrevious(value);
    setRaw(String(value));
  }
  return (
    <Field>
      <FieldHeader
        label={label}
        htmlFor={id}
        required={required}
        description={description}
        onRemove={onRemove}
      />
      <Input
        id={id}
        inputMode="decimal"
        value={raw}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value;
          setRaw(next);
          if (next.trim() && Number.isFinite(Number(next))) onChange(Number(next));
        }}
        onBlur={() => setRaw(String(value))}
        aria-describedby={description ? id + '-help' : undefined}
      />
      {description ? (
        <FieldDescription className="sr-only" id={id + '-help'}>
          {description}
        </FieldDescription>
      ) : null}
    </Field>
  );
}
