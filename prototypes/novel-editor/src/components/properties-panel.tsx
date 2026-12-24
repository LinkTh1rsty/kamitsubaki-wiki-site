import { workbenchText as t } from '@/lib/workbench-copy';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MetadataFields } from './metadata-fields';
import { Plus, X, SlidersHorizontal, Check, PanelRightClose, Search, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FieldGroup, FieldSet, FieldLegend, FieldDescription } from '@/components/ui/field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { TextField, ChoiceField, FieldHeader } from './form-fields';
import { isValidEntityId, slugifyEntityId, type WikiMetadata } from '@/lib/wiki-document';
import { newDraft } from '../../../../src/lib/visualEditor.mjs';
import { collectionByType } from '../../../../src/lib/contentLayout.mjs';
import { entityCompleteness } from '../../../../src/lib/entityCompleteness.mjs';
import { metadataSections, metadataGuide, metadataDisplayLabel } from '@/lib/metadata-guide';
import { Input } from '@/components/ui/input';

export const entityTypeLabels: Record<string, string> = {
  'virtual-avatar': '虚拟艺人',
  person: '人物',
  unit: '组合',
  'software-voice': '音乐同位体',
  'work-track': '歌曲',
  'work-release': '唱片',
  project: '企划',
  organization: '组织',
  'live-event': '演出',
  'lore-concept': '设定',
  'editorial-article': '文章',
};

const entityUrlSegments: Record<string, string> = {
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

const completenessTierLabels: Record<string, string> = {
  complete: '资料完善',
  good: '较完整',
  brief: '简略',
  stub: '待补全',
};

export type OutlineItem = { text: string; level: number; position: number };

export function PropertiesPanel({
  metadata,
  onChange,
  locked,
  pending = false,
  onClose,
  embeddedInInspector = false,
  focusField,
  documentImages,
}: {
  onClose?: () => void;
  metadata: WikiMetadata;
  onChange: (value: WikiMetadata) => void;
  locked: boolean;
  pending?: boolean;
  embeddedInInspector?: boolean;
  focusField?: { field: string; seq: number } | null;
  documentImages?: { url: string; label: string }[];
}) {
  const [tag, setTag] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [activeSection, setActiveSection] = useState('basic');
  const prefix = useId();
  const root = useRef<HTMLElement>(null);
  const articleMode = metadata.entityType === 'editorial-article';

  const originalSections = metadataSections(metadata);
  const sections = articleMode
    ? {
        basic: [],
        domain: ['articleCategory'],
        relations: ['relatedEntities'],
        display: [],
        other: Object.keys(metadata).filter(
          (key) =>
            ![
              'schemaVersion',
              'id',
              'locale',
              'entityType',
              'title',
              'summary',
              'articleCategory',
              'relatedEntities',
              'articleMediaRefs',
            ].includes(key),
        ),
      }
    : originalSections;

  const completeness = useMemo(() => {
    if (articleMode) return null;
    try {
      return entityCompleteness(metadata as any);
    } catch {
      return null;
    }
  }, [articleMode, metadata]);

  const scrollToElement = (target: HTMLElement | null) => {
    if (!target) return;
    let scroll = root.current?.parentElement;
    while (scroll && !/auto|scroll/.test(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
    if (!scroll) return;
    const headerHeight = root.current?.querySelector('.wiki-property-header')?.getBoundingClientRect().height || 0;
    scroll.scrollTo({
      top: scroll.scrollTop + target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - headerHeight - 16,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  const navigate = (key: string) => {
    setActiveSection(key);
    setFilterQuery('');
    requestAnimationFrame(() => {
      const section = root.current?.querySelector<HTMLElement>(`[id="${prefix + key}"]`);
      scrollToElement(section || null);
    });
  };

  const jumpToField = (fieldPath: string) => {
    setFilterQuery('');
    requestAnimationFrame(() => {
      const exact =
        root.current?.querySelector<HTMLElement>(`[data-meta-field="${CSS.escape(fieldPath)}"]`) ||
        root.current?.querySelector<HTMLElement>(`[data-meta-field="${CSS.escape(fieldPath.split('.')[0])}"]`);
      if (!exact) return;
      scrollToElement(exact);
      exact.dataset.flash = 'true';
      setTimeout(() => {
        delete exact.dataset.flash;
      }, 1500);
      const focusable = exact.querySelector<HTMLElement>('input, textarea, button, select');
      focusable?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (focusField?.field) {
      jumpToField(focusField.field);
    }
  }, [focusField?.field, focusField?.seq]);

  const countFilled = (keys: string[]) =>
    keys.filter((key) => {
      const val = (metadata as any)[key];
      if (val == null || val === '') return false;
      if (Array.isArray(val)) return val.length > 0;
      if (typeof val === 'object') return Object.values(val).some((v) => v != null && v !== '' && (!Array.isArray(v) || v.length > 0));
      return true;
    }).length;

  const section = (key: string, title: string, description: string, fields: string[]) => (
    <section id={prefix + key} className="wiki-property-section" key={key}>
      <FieldSet>
        <FieldLegend>{title}</FieldLegend>
        <FieldDescription>{description}</FieldDescription>
        <MetadataFields
          value={metadata}
          onChange={onChange}
          locked={locked}
          include={fields}
          filterQuery={filterQuery}
          documentImages={documentImages}
        />
      </FieldSet>
    </section>
  );

  const nameKey = metadata.name !== undefined ? 'name' : 'title';
  const changeType = (entityType: string) => {
    const template = newDraft((collectionByType as Record<string, string>)[entityType], metadata.locale || 'zh').meta as WikiMetadata;
    const next: WikiMetadata = { ...template, ...metadata, entityType };
    const previousTemplate = newDraft((collectionByType as Record<string, string>)[metadata.entityType] || 'articles', metadata.locale || 'zh')
      .meta as WikiMetadata;
    for (const key of Object.keys(previousTemplate)) {
      if (!(key in template) && JSON.stringify(metadata[key]) === JSON.stringify(previousTemplate[key])) delete next[key];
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

  const tags = Array.isArray(metadata.tags) ? metadata.tags : [];
  const addTag = () => {
    const value = tag.trim();
    if (value && !tags.includes(value)) onChange({ ...metadata, tags: [...tags, value] });
    setTag('');
  };

  if (pending) {
    return (
      <aside className="wiki-properties-content" data-embedded-inspector={embeddedInInspector || undefined}>
        {!embeddedInInspector ? (
          <header className="wiki-property-header">
            <h2>{t('词条属性')}</h2>
            {onClose ? (
              <Button variant="ghost" onClick={onClose}>
                {t('收起词条属性')}
              </Button>
            ) : null}
          </header>
        ) : null}
        <div className="p-4">
          <Alert>
            <AlertDescription>{t('请先应用或放弃源码修改，再调整文档属性。')}</AlertDescription>
          </Alert>
        </div>
      </aside>
    );
  }

  const q = filterQuery.trim().toLowerCase();
  const showBasicNative = (keywords: string) => !q || keywords.toLowerCase().includes(q);
  const navItems = articleMode
    ? ([
        ['basic', '基本', 0],
        ['domain', '分类', countFilled(sections.domain)],
        ['relations', '相关', countFilled(sections.relations)],
      ] as const)
    : ([
        ['basic', '基本', 0],
        ['domain', '专属', countFilled(sections.domain)],
        ['relations', '关系', countFilled(sections.relations)],
        ['display', '展示', countFilled(sections.display)],
      ] as const);

  return (
    <aside
      ref={root}
      className="wiki-properties-content"
      data-embedded-inspector={embeddedInInspector || undefined}
      aria-label={t('词条属性表单')}
    >
      <header className="wiki-property-header">
        {!embeddedInInspector ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <h2>{articleMode ? t('文章属性') : t('词条属性')}</h2>
              {onClose ? (
                <Button variant="ghost" size="icon-sm" aria-label={t('收起词条属性')} onClick={onClose}>
                  <PanelRightClose />
                </Button>
              ) : null}
            </div>
            <p>
              {articleMode
                ? t('标题和简介用于文章列表；分类与相关词条帮助读者查找。图片来源可在添加图片时填写，投稿前会再次检查。')
                : t('补全阅读页的资料。未确认的信息可先留空，草稿会自动保存在本地。')}
            </p>
          </>
        ) : null}

        {/* Sticky Quick Search + Section Anchors */}
        <div className="wiki-prop-sticky-tools">
          <div className="wiki-inline-find-input">
            <Search className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label="筛选属性字段"
              placeholder="筛选字段（如 封面、来源、链接、别名…）"
              value={filterQuery}
              onChange={(event) => setFilterQuery(event.target.value)}
            />
            {filterQuery ? (
              <button
                type="button"
                className="wiki-prop-clear-search"
                aria-label="清空字段筛选"
                onClick={() => setFilterQuery('')}
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>

          <nav aria-label={t('属性分区')} className="wiki-prop-section-nav">
            {navItems.map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className="wiki-prop-nav-btn"
                data-active={activeSection === key && !q ? true : undefined}
                onClick={() => navigate(key)}
              >
                <span>{label}</span>
                {count > 0 ? <span className="wiki-prop-nav-count tabular-nums">{count}</span> : null}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <div className="wiki-property-body">
        {/* Live Entry Completeness Radar (shared with public Wiki reader) */}
        {completeness && !q ? (
          <section className="wiki-completeness-card" data-tier={completeness.tier} aria-label="词条完备度">
            <div className="wiki-completeness-top">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted-foreground">
                <Sparkles className="size-3" aria-hidden="true" />
                词条资料完备度
              </span>
              <div className="flex items-center gap-1.5">
                <strong className="text-sm font-semibold tabular-nums">{completeness.score}</strong>
                <span className="wiki-completeness-tier" data-tier={completeness.tier}>
                  {completenessTierLabels[completeness.tier] || completeness.tier}
                </span>
              </div>
            </div>
            <div className="wiki-completeness-track" aria-hidden="true">
              <div
                className="wiki-completeness-fill"
                data-tier={completeness.tier}
                style={{ width: `${Math.max(4, Math.min(100, completeness.score))}%` }}
              />
            </div>
            {completeness.missing.length > 0 ? (
              <div className="wiki-completeness-missing">
                {completeness.missing.map((item) => (
                  <button
                    key={item.field}
                    type="button"
                    className="wiki-completeness-chip"
                    onClick={() => jumpToField(item.field)}
                  >
                    <span>+ {metadataDisplayLabel(item.field)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground mt-1">核心推荐资料均已补齐。</p>
            )}
          </section>
        ) : null}

        <section id={prefix + 'basic'} className="wiki-property-section">
          <FieldSet>
            <FieldLegend>{t('基本资料')}</FieldLegend>
            <FieldDescription>{t('读者首先看到的名称和简介，也是站内查找词条的依据。')}</FieldDescription>
            <FieldGroup>
              {showBasicNative('名称 标题 name title') ? (
                <div data-meta-field={nameKey}>
                  <TextField
                    label={nameKey === 'name' ? t('名称') : t('标题')}
                    value={metadata[nameKey] || ''}
                    required
                    placeholder={nameKey === 'name' ? t('例如 花譜') : t('填写作品或文章的正式标题')}
                    description={t('显示在阅读页顶部，也作为词条列表和链接的名称。')}
                    onChange={(value) => onChange({ ...metadata, [nameKey]: value })}
                  />
                </div>
              ) : null}

              {!articleMode && !locked && showBasicNative('永久 id slug 短标识 url') ? (
                <div className="space-y-1.5" data-meta-field="id">
                  <TextField
                    label={t('永久 ID（URL 短标识）')}
                    value={metadata.id || ''}
                    required
                    placeholder={metadataGuide('id').placeholder}
                    description={metadataGuide('id').description}
                    onChange={(id) => onChange({ ...metadata, id: id.toLowerCase().replace(/\s+/g, '-') })}
                  />
                  {(() => {
                    const urlSeg = entityUrlSegments[metadata.entityType] || 'entries';
                    const localeCode = metadata.locale || 'zh';
                    const rawHint = String(
                      metadata.romanizedName || metadata.romanizedTitle || metadata.name || metadata.title || '',
                    );
                    const suggested = slugifyEntityId(rawHint);
                    const canSuggest = Boolean(suggested && isValidEntityId(suggested) && suggested !== metadata.id);
                    const invalid = !metadata.id || !isValidEntityId(String(metadata.id));
                    return (
                      <div className="wiki-slug-guide" data-invalid={invalid || undefined}>
                        <div className="wiki-slug-guide-url">
                          <span className="wiki-slug-guide-k">网址预览</span>
                          <code>
                            /{localeCode}/{urlSeg}/<strong>{metadata.id || 'your-id'}</strong>
                          </code>
                        </div>
                        <p className="wiki-slug-guide-examples">
                          示例：<strong>花譜 → kaf</strong> · <strong>V.W.P → v-w-p</strong> · <strong>不可解 → fukakai</strong>
                        </p>
                        <p className="wiki-slug-guide-rule">
                          {String(metadata.id || '').startsWith('local-')
                            ? t('不能以 local- 开头，请改为小写英文/罗马字短标识，发布后不可修改。')
                            : invalid
                              ? t('请填写小写英文、数字或短横线（-），跨语言共用，发布后不可修改。')
                              : t('格式有效 · 跨中/日/英三语共用此标识，发布后不可修改。')}
                        </p>
                        {canSuggest ? (
                          <button
                            type="button"
                            className="wiki-slug-suggest-btn"
                            onClick={() => onChange({ ...metadata, id: suggested })}
                          >
                            <Sparkles className="size-3" aria-hidden="true" />
                            <span>一键填入建议 ID：{suggested}</span>
                          </button>
                        ) : null}
                      </div>
                    );
                  })()}
                </div>
              ) : null}

              {showBasicNative('语言 类型 locale entityType 词条语言 词条类型') ? (
                <FieldGroup className="wiki-property-pair">
                  <ChoiceField
                    label={t('词条语言')}
                    value={metadata.locale || 'zh'}
                    disabled={locked}
                    description={
                      locked
                        ? t('已有词条的语言与文件对应。繁体页面由简体原文自动生成。')
                        : t('选择简体中文、日文或英文。繁体页面由简体原文自动生成。')
                    }
                    onChange={(locale) => onChange({ ...metadata, locale })}
                    options={Array.from(
                      new Map([
                        ['zh', '简体中文'],
                        ['ja', '日本語'],
                        ['en', 'English'],
                        ...(metadata.locale && !['zh', 'ja', 'en'].includes(metadata.locale)
                          ? [[metadata.locale, metadata.locale]]
                          : []),
                      ] as [string, string][]),
                    )}
                  />
                  <ChoiceField
                    label={t('词条类型')}
                    value={metadata.entityType || 'editorial-article'}
                    disabled={locked}
                    description={locked ? t('已有词条的类型与目录对应。') : t('决定下方需要填写的专属资料。')}
                    onChange={changeType}
                    options={Object.entries(entityTypeLabels)}
                  />
                </FieldGroup>
              ) : null}

              {showBasicNative('一句话简介 简介 summary 摘要') ? (
                <div data-meta-field="summary">
                  <TextField
                    label={t('一句话简介')}
                    value={metadata.summary || ''}
                    multiline
                    placeholder={t('用一两句话说明这是谁、是什么作品或记录了什么。')}
                    description={t('显示在词条列表和链接预览中，帮助读者快速了解内容。')}
                    onChange={(summary) => onChange({ ...metadata, summary })}
                  />
                </div>
              ) : null}

              <MetadataFields
                value={metadata}
                onChange={onChange}
                locked={locked}
                include={sections.basic}
                filterQuery={filterQuery}
                documentImages={documentImages}
              />

              {!articleMode && showBasicNative('标签 tags 关键词') ? (
                <FieldSet className="wiki-property-tags" data-meta-field="tags">
                  <FieldHeader
                    asLegend
                    label={t('标签')}
                    description={t('补充主题关键词，每个标签只填一个词，便于资料整理。')}
                    badge={tags.length > 0 ? <span className="wiki-meta-list-count tabular-nums">{tags.length}</span> : null}
                  />
                  {tags.length > 0 ? (
                    <div className="wiki-tag-chip-list">
                      {tags.map((value: string, index: number) => (
                        <span key={value + index} className="wiki-tag-chip">
                          <span className="truncate">{value}</span>
                          <button
                            type="button"
                            className="wiki-tag-chip-del"
                            aria-label={`移除标签 ${value}`}
                            onClick={() => onChange({ ...metadata, tags: tags.filter((_tag: string, key: number) => key !== index) })}
                          >
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <div className="wiki-tag-input-row">
                    <Input
                      aria-label={t('新标签')}
                      placeholder={t('输入标签，按 Enter 添加')}
                      value={tag}
                      onChange={(event) => setTag(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          addTag();
                        }
                      }}
                    />
                    <Button type="button" variant="outline" size="sm" aria-label={t('添加标签')} disabled={!tag.trim()} onClick={addTag}>
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                </FieldSet>
              ) : null}
            </FieldGroup>
          </FieldSet>
        </section>

        {section(
          'domain',
          (entityTypeLabels[metadata.entityType] || '词条') + '资料',
          articleMode
            ? t('文章使用登录账号的署名，审核通过后记录发布日期。这里只需选择文章分类。')
            : t('只填写有依据的信息。这些资料会用于阅读页信息栏和对应类型的列表。'),
          sections.domain,
        )}

        {section(
          'relations',
          articleMode ? t('相关词条') : t('关系与来源'),
          articleMode
            ? t('选择文章涉及的人物、作品或企划，读者可从文章继续浏览这些资料。')
            : t('关联其他词条，并提供原始资料，方便读者继续查阅与核对。'),
          sections.relations,
        )}

        {!articleMode
          ? section('display', '展示与收录', '调整封面、导航归属与搜索信息。通常可以先沿用默认设置。', sections.display)
          : null}

        {!q ? (
          <details className="wiki-property-advanced">
            <summary>
              <SlidersHorizontal aria-hidden="true" />
              {t('高级与兼容属性')}
            </summary>
            <FieldGroup>
              <TextField
                label={t('永久 ID')}
                value={metadata.id || ''}
                disabled={locked}
                description={metadataGuide('id').description}
                placeholder={metadataGuide('id').placeholder}
                onChange={(id) => onChange({ ...metadata, id })}
              />
              {sections.other.length ? (
                <>
                  <FieldDescription>
                    {articleMode
                      ? t('以下属性保留在本地 Markdown 中。文章投稿仅保存标题、简介、正文、分类、相关词条与图片说明；原作者和原始日期仍保留在导出文件。')
                      : t('以下为导入文件的其他属性。编辑器会保留这些内容；不确定用途时可保持原值。')}
                  </FieldDescription>
                  <MetadataFields
                    value={metadata}
                    onChange={onChange}
                    locked={locked}
                    include={sections.other}
                    documentImages={documentImages}
                  />
                </>
              ) : null}
            </FieldGroup>
          </details>
        ) : null}

        <p className="wiki-property-save-note">
          <Check aria-hidden="true" />
          {t('修改自动保存在当前浏览器，可用撤销或时光机恢复。')}
        </p>
      </div>
    </aside>
  );
}
