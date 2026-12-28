import { workbenchText as t } from '@/lib/workbench-copy';
import { createContext, useContext, useEffect, useMemo, useState, useId } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription } from '@/components/ui/field';
import { FieldHeader } from './form-fields';
import type { CatalogEntry } from '../../server/local-api';

type CatalogMatcher = (catalog: CatalogEntry[], options: { entityTypes?: string[]; query: string; limit: number }) => CatalogEntry[];

export const CatalogContext = createContext<{ entries: CatalogEntry[]; locale: string; loading?: boolean }>({
  entries: [],
  locale: 'zh',
});

export function EntrySearch({
  onSelect,
  imagesOnly = false,
  entityTypes,
}: {
  entityTypes?: string[];
  imagesOnly?: boolean;
  onSelect: (entry: CatalogEntry) => void;
}) {
  const { entries, locale, loading } = useContext(CatalogContext);
  const [query, setQuery] = useState('');
  const [matcher, setMatcher] = useState<CatalogMatcher>();

  useEffect(() => {
    let active = true;
    import('../../../../src/lib/editorMetadataPresets.mjs').then((module) => {
      if (active) setMatcher(() => module.metadataCatalogMatches);
    });
    return () => {
      active = false;
    };
  }, []);

  const localized = useMemo(() => {
    const unique = new Map<string, CatalogEntry>();
    for (const entry of [
      ...entries.filter((entry) => entry.locale === locale),
      ...entries.filter((entry) => entry.locale === 'zh'),
      ...entries,
    ]) {
      if (entry.id && !unique.has(entry.id)) unique.set(entry.id, entry);
    }
    return [...unique.values()].filter((entry) => !imagesOnly || entry.image);
  }, [entries, locale, imagesOnly]);

  const results = useMemo(
    () => (matcher ? (matcher(localized, { entityTypes, query, limit: 30 }) as CatalogEntry[]) : []),
    [localized, entityTypes, query, matcher],
  );

  return (
    <div className="flex flex-col gap-2.5">
      <Input
        aria-label={t('搜索关联词条')}
        placeholder={t('搜索名称、别名或英文名')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="wiki-entry-results">
        {results.map((entry) => (
          <Button
            key={entry.path}
            type="button"
            variant="ghost"
            className="wiki-entry-result"
            onClick={() => onSelect(entry)}
          >
            {imagesOnly && entry.image ? <img src={entry.image} alt="" loading="lazy" /> : null}
            <span>{entry.title}</span>
            <small>{entry.romanized}</small>
          </Button>
        ))}
        {!matcher || loading ? (
          <p role="status" className="text-xs text-muted-foreground py-2">
            {t('正在准备词条搜索…')}
          </p>
        ) : !results.length ? (
          <p className="text-xs text-muted-foreground py-2">{t('没有找到对应词条。')}</p>
        ) : null}
      </div>
    </div>
  );
}

export function EntityPicker({
  label,
  value,
  onChange,
  entityTypes,
  description,
  required = false,
  onRemove,
}: {
  description?: string;
  label: string;
  value: string;
  onChange: (id: string) => void;
  entityTypes?: string[];
  required?: boolean;
  onRemove?: () => void;
}) {
  const id = useId();
  const { entries, locale, loading } = useContext(CatalogContext);
  const [open, setOpen] = useState(false);
  const selected =
    entries.find((entry) => entry.id === value && entry.locale === locale) ||
    entries.find((entry) => entry.id === value);

  return (
    <Field>
      <FieldHeader
        label={label}
        htmlFor={id}
        required={required}
        description={description}
        onRemove={onRemove}
      />
      <div className="wiki-entity-picker-row">
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-describedby={description ? id + '-help' : undefined}
          aria-label={`选择${label}`}
          aria-expanded={open}
          className="wiki-entity-picker-btn"
          onClick={() => setOpen(!open)}
        >
          <Search className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
          <span className="truncate">
            {selected?.title ||
              (value ? (loading ? t('正在读取词条…') : `词条暂不可用（${value}）`) : t('选择站内词条'))}
          </span>
        </Button>
        {value ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="wiki-entity-clear-btn"
            aria-label={t('清除')}
            title={t('清除已选词条')}
            onClick={() => onChange('')}
          >
            <X className="size-3.5" />
          </Button>
        ) : null}
      </div>
      {description ? (
        <FieldDescription className="sr-only" id={id + '-help'}>
          {description}
        </FieldDescription>
      ) : null}
      {open ? (
        <div className="wiki-inline-entity-picker">
          <EntrySearch
            entityTypes={entityTypes}
            onSelect={(entry) => {
              onChange(entry.id);
              setOpen(false);
            }}
          />
          <Button type="button" variant="ghost" size="xs" className="mt-1.5" onClick={() => setOpen(false)}>
            {t('收起选择')}
          </Button>
        </div>
      ) : null}
    </Field>
  );
}
