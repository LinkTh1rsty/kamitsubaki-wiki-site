import { HelpTip } from './help-tip';
import { workbenchText as t } from '@/lib/workbench-copy';
import { useId, useRef, useState, type ReactNode } from 'react';
import { ListFilter, PenLine, RotateCcw, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, FieldLabel, FieldLegend, FieldDescription } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const stripRequiredSuffix = (label: string) => label.replace(/\s*·\s*必填$/, '').trim();
const CUSTOM_SENTINEL = '__wiki_custom_input__';

/**
 * Unified field header with crisp horizontal alignment:
 * Left: Label + subtle red required asterisk (*) + inline HelpTip (?)
 * Right: optional count badge + optional reset / remove (×) button (never overlaps!)
 */
export function FieldHeader({
  label,
  htmlFor,
  required = false,
  description,
  badge,
  onRemove,
  removeLabel,
  onReset,
  resetLabel,
  asLegend = false,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  description?: string;
  badge?: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  onReset?: () => void;
  resetLabel?: string;
  asLegend?: boolean;
}) {
  const cleanLabel = stripRequiredSuffix(label);
  const translated = t(cleanLabel);

  return (
    <div className="wiki-field-head">
      <div className="wiki-field-head-main">
        {asLegend ? (
          <FieldLegend variant="label" className="wiki-field-head-label">
            <span>{translated}</span>
            {required ? (
              <span className="wiki-req-star" aria-label="必填" title="必填项">
                *
              </span>
            ) : null}
          </FieldLegend>
        ) : (
          <FieldLabel htmlFor={htmlFor} className="wiki-field-head-label">
            <span>{translated}</span>
            {required ? (
              <span className="wiki-req-star" aria-label="必填" title="必填项">
                *
              </span>
            ) : null}
          </FieldLabel>
        )}
        {description ? <HelpTip label={cleanLabel} text={description} /> : null}
      </div>

      {badge || onReset || onRemove ? (
        <div className="wiki-field-head-aside">
          {badge}
          {onReset ? (
            <button
              type="button"
              className="wiki-field-reset-btn"
              aria-label={resetLabel || `重置${cleanLabel}为默认`}
              title={resetLabel || `此分组为必填资料，点击重置为默认状态`}
              onClick={onReset}
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>重置</span>
            </button>
          ) : null}
          {onRemove ? (
            <button
              type="button"
              className="wiki-field-remove-btn"
              aria-label={removeLabel || `移除${cleanLabel}属性`}
              title={`移除${cleanLabel}`}
              onClick={onRemove}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  multiline = false,
  description,
  placeholder,
  disabled = false,
  required = false,
  onRemove,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  description?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  onRemove?: () => void;
}) {
  const id = useId();
  return (
    <Field data-disabled={disabled || undefined}>
      <FieldHeader
        label={label}
        htmlFor={id}
        required={required}
        description={description}
        onRemove={onRemove}
      />
      {multiline ? (
        <Textarea
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t(placeholder)}
          disabled={disabled}
          required={required}
          aria-describedby={description ? id + '-help' : undefined}
        />
      ) : (
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t(placeholder)}
          disabled={disabled}
          required={required}
          aria-describedby={description ? id + '-help' : undefined}
        />
      )}
      {description ? (
        <FieldDescription className="sr-only" id={id + '-help'}>
          {t(description)}
        </FieldDescription>
      ) : null}
    </Field>
  );
}

/**
 * ChoiceField supporting both strict presets and hybrid "preset + custom text" mode.
 * When `allowCustom` is true, users can pick any preset OR switch to free custom input
 * via the inline pencil toggle or the bottom "自定义输入…" option inside the dropdown.
 */
export function ChoiceField({
  label,
  value,
  onChange,
  options,
  disabled = false,
  description,
  required = false,
  onRemove,
  allowCustom = false,
  customPlaceholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
  disabled?: boolean;
  description?: string;
  required?: boolean;
  onRemove?: () => void;
  allowCustom?: boolean;
  customPlaceholder?: string;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const choices = [
    ...new Map(options.filter(([key]) => typeof key === 'string' && key !== '').map((row) => [row[0], row])).values(),
  ];
  const isPreset = !value || choices.some(([key]) => key === value);
  const [customMode, setCustomMode] = useState(false);
  const showingCustom = allowCustom && (customMode || !isPreset);

  const enterCustomMode = () => {
    setCustomMode(true);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  };

  return (
    <Field data-disabled={disabled || undefined}>
      <FieldHeader
        label={label}
        htmlFor={id}
        required={required}
        description={description}
        onRemove={onRemove}
      />

      {showingCustom ? (
        <div className="wiki-choice-row">
          <Input
            ref={inputRef}
            id={id}
            value={value}
            disabled={disabled}
            required={required}
            placeholder={customPlaceholder || `输入自定义${stripRequiredSuffix(label)}…`}
            aria-describedby={description ? id + '-help' : undefined}
            onChange={(event) => onChange(event.target.value)}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="wiki-choice-mode-btn"
                disabled={disabled}
                aria-label={`从预设选择${stripRequiredSuffix(label)}`}
                title="从预设列表中选择"
              >
                <ListFilter className="size-3.5" aria-hidden="true" />
                <span>预设</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-64 overflow-y-auto min-w-44">
              <DropdownMenuGroup>
                {choices.map(([key, text]) => (
                  <DropdownMenuItem
                    key={key}
                    onSelect={() => {
                      setCustomMode(false);
                      onChange(key);
                    }}
                  >
                    <span>{t(text)}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <div className="wiki-choice-row">
          <Select
            value={value}
            onValueChange={(next) => {
              if (next === CUSTOM_SENTINEL) {
                enterCustomMode();
              } else {
                setCustomMode(false);
                onChange(next);
              }
            }}
            disabled={disabled}
          >
            <SelectTrigger
              id={id}
              className="flex-1 min-w-0"
              aria-describedby={description ? id + '-help' : undefined}
            >
              <SelectValue placeholder={t('请选择')} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {choices.map(([key, text]) => (
                  <SelectItem key={key} value={key}>
                    {t(text)}
                  </SelectItem>
                ))}
              </SelectGroup>
              {allowCustom ? (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectItem value={CUSTOM_SENTINEL} className="wiki-choice-custom-item">
                      自定义输入…
                    </SelectItem>
                  </SelectGroup>
                </>
              ) : null}
            </SelectContent>
          </Select>

          {allowCustom ? (
            <button
              type="button"
              className="wiki-choice-mode-btn wiki-choice-mode-btn--icon"
              disabled={disabled}
              aria-label={`自定义输入${stripRequiredSuffix(label)}`}
              title="切换为自由自定义输入"
              onClick={enterCustomMode}
            >
              <PenLine className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      )}

      {description ? (
        <FieldDescription className="sr-only" id={id + '-help'}>
          {t(description)}
        </FieldDescription>
      ) : null}
    </Field>
  );
}
