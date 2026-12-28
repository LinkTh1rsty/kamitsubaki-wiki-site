import { Popover } from 'radix-ui';
import { workbenchText as t } from '@/lib/workbench-copy';

export function HelpTip({ label, text }: { label: string; text: string }) {
  const translatedLabel = t(label);
  const translatedText = t(text);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="wiki-help-trigger"
          aria-label={`${translatedLabel} — ?`}
          title={translatedLabel}
        >
          <span aria-hidden="true">?</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="wiki-help-content" sideOffset={8} collisionPadding={16}>
          <div className="wiki-help-head">
            <span className="wiki-help-dot" aria-hidden="true" />
            <strong>{translatedLabel}</strong>
          </div>
          <p>{translatedText}</p>
          <Popover.Arrow className="wiki-help-arrow" width={12} height={6} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
