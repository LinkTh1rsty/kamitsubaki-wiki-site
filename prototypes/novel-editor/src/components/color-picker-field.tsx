import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Palette, Pipette } from 'lucide-react';
import { Field, FieldDescription } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { FieldHeader } from './form-fields';

type HSV = { h: number; s: number; v: number };

const KAMITSUBAKI_PRESET_COLORS: { name: string; hex: string }[] = [
  { name: '花譜粉', hex: '#f29ac2' },
  { name: '红花绯', hex: '#e94d78' },
  { name: '理芽蓝', hex: '#5ea9d6' },
  { name: '观测深蓝', hex: '#1e3a5f' },
  { name: '春猿火红', hex: '#dc3545' },
  { name: '烈焰琥珀', hex: '#e67e22' },
  { name: '情緒柔白', hex: '#e8edf2' },
  { name: '情绪冰蓝', hex: '#8fb4d9' },
  { name: '幸祜紫', hex: '#8e6ccf' },
  { name: '深渊紫', hex: '#5b3e96' },
  { name: '可不樱', hex: '#f5b8d0' },
  { name: '星界苍', hex: '#6488ea' },
  { name: '青瓷绿', hex: '#10b981' },
  { name: '青苔翠', hex: '#2e8b7a' },
  { name: '琥珀金', hex: '#f59e0b' },
  { name: '曜石黑', hex: '#18181b' },
  { name: '观测灰', hex: '#71717a' },
  { name: '柔光白', hex: '#f8fafc' },
];

export function normalizeHexColor(raw: string): string | null {
  const trimmed = raw.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    const [r, g, b] = trimmed.split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) {
    return `#${trimmed}`.toLowerCase();
  }
  return null;
}

export function hexToHsv(hex: string): HSV {
  const norm = normalizeHexColor(hex) || '#f29ac2';
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
}

export function hsvToHex({ h, s, v }: HSV): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const vv = Math.max(0, Math.min(100, v)) / 100;
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Interactive visual color picker with 2D Saturation/Value canvas, full-spectrum
 * Hue slider, 18 curated Kamitsubaki/Observatory swatches, Hex input, and native eyedropper fallback.
 */
export function ColorPickerField({
  label,
  value,
  onChange,
  description,
  placeholder = '#f29ac2',
  required = false,
  onRemove,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  description?: string;
  placeholder?: string;
  required?: boolean;
  onRemove?: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const validHex = normalizeHexColor(value);
  const [hsv, setHsv] = useState<HSV>(() => hexToHsv(validHex || '#f29ac2'));
  const svCanvasRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);
  const nativeColorRef = useRef<HTMLInputElement>(null);

  // Sync internal HSV when external value changes to a different valid color
  useEffect(() => {
    if (!validHex) return;
    if (hsvToHex(hsv) !== validHex) {
      setHsv(hexToHsv(validHex));
    }
  }, [validHex]);

  const applyHsv = (next: HSV) => {
    setHsv(next);
    onChange(hsvToHex(next));
  };

  const updateSvFromPointer = (clientX: number, clientY: number) => {
    const el = svCanvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * 100;
    const v = (1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))) * 100;
    applyHsv({ ...hsv, s: Math.round(s), v: Math.round(v) });
  };

  const updateHueFromPointer = (clientX: number) => {
    const el = hueBarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    applyHsv({ ...hsv, h: Math.round(ratio * 359) });
  };

  const displayHex = validHex || hsvToHex(hsv);

  return (
    <Field>
      <FieldHeader
        label={label}
        htmlFor={id}
        required={required}
        description={description}
        onRemove={onRemove}
      />

      <div className="wiki-color-control-row">
        <button
          type="button"
          className="wiki-color-trigger-swatch"
          aria-label={`展开${label}选色板`}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          title="点击展开可视化选色板"
        >
          <span
            className="wiki-color-trigger-fill"
            style={{ backgroundColor: validHex || 'transparent' }}
            data-empty={!validHex || undefined}
          />
        </button>

        <Input
          id={id}
          value={value}
          placeholder={placeholder}
          className="wiki-color-hex-input"
          spellCheck={false}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            const norm = normalizeHexColor(value);
            if (norm && norm !== value) onChange(norm);
          }}
          aria-describedby={description ? id + '-help' : undefined}
        />

        <button
          type="button"
          className="wiki-color-toggle-btn"
          data-open={open || undefined}
          aria-expanded={open}
          aria-label={open ? '收起选色板' : '展开选色板'}
          onClick={() => setOpen((prev) => !prev)}
        >
          <Palette className="size-3.5" aria-hidden="true" />
          <span>选色</span>
          {open ? <ChevronUp className="size-3 opacity-70" /> : <ChevronDown className="size-3 opacity-70" />}
        </button>
      </div>

      {open ? (
        <div className="wiki-color-panel" role="group" aria-label={`${label}可视化选色板`}>
          {/* 2D Saturation / Value interactive gradient canvas */}
          <div
            ref={svCanvasRef}
            className="wiki-color-sv-canvas"
            style={{ backgroundColor: `hsl(${hsv.h}, 100%, 50%)` }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              updateSvFromPointer(event.clientX, event.clientY);
            }}
            onPointerMove={(event) => {
              if (event.buttons === 1) {
                updateSvFromPointer(event.clientX, event.clientY);
              }
            }}
          >
            <div className="wiki-color-sv-white" />
            <div className="wiki-color-sv-black" />
            <span
              className="wiki-color-sv-thumb"
              style={{
                left: `${hsv.s}%`,
                top: `${100 - hsv.v}%`,
                backgroundColor: displayHex,
              }}
            />
          </div>

          {/* Full-spectrum Hue slider */}
          <div
            ref={hueBarRef}
            className="wiki-color-hue-rail"
            role="slider"
            aria-label="色相"
            aria-valuemin={0}
            aria-valuemax={359}
            aria-valuenow={hsv.h}
            tabIndex={0}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              updateHueFromPointer(event.clientX);
            }}
            onPointerMove={(event) => {
              if (event.buttons === 1) {
                updateHueFromPointer(event.clientX);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight') {
                event.preventDefault();
                applyHsv({ ...hsv, h: (hsv.h + 5) % 360 });
              } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                applyHsv({ ...hsv, h: (hsv.h + 355) % 360 });
              }
            }}
          >
            <span
              className="wiki-color-hue-thumb"
              style={{
                left: `${(hsv.h / 359) * 100}%`,
                backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
              }}
            />
          </div>

          {/* Curated 18-color Kamitsubaki & Observatory swatches */}
          <div className="wiki-color-presets" role="list" aria-label="快捷配色色盘">
            {KAMITSUBAKI_PRESET_COLORS.map((preset) => {
              const active = validHex === preset.hex;
              return (
                <button
                  key={preset.hex}
                  type="button"
                  role="listitem"
                  className="wiki-color-preset-dot"
                  data-active={active || undefined}
                  aria-label={`${preset.name} ${preset.hex}`}
                  title={`${preset.name} (${preset.hex})`}
                  style={{ backgroundColor: preset.hex }}
                  onClick={() => {
                    setHsv(hexToHsv(preset.hex));
                    onChange(preset.hex);
                  }}
                />
              );
            })}
          </div>

          {/* Footer: current color readout + native system color picker */}
          <div className="wiki-color-panel-foot">
            <div className="wiki-color-readout">
              <span className="wiki-color-readout-dot" style={{ backgroundColor: displayHex }} />
              <code className="tabular-nums">{displayHex.toUpperCase()}</code>
            </div>

            <div className="wiki-color-foot-actions">
              <button
                type="button"
                className="wiki-color-native-btn"
                onClick={() => nativeColorRef.current?.click()}
                title="打开系统取色器 / 吸管"
              >
                <Pipette className="size-3" aria-hidden="true" />
                <span>系统取色</span>
              </button>
              <input
                ref={nativeColorRef}
                type="color"
                className="sr-only"
                aria-label={`使用系统取色器选择${label}`}
                value={displayHex}
                onChange={(event) => {
                  setHsv(hexToHsv(event.target.value));
                  onChange(event.target.value.toLowerCase());
                }}
              />
            </div>
          </div>
        </div>
      ) : null}

      {description ? (
        <FieldDescription className="sr-only" id={id + '-help'}>
          {description}
        </FieldDescription>
      ) : null}
    </Field>
  );
}
