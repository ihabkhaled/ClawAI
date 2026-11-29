import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { HighlightCopyButton } from '@/components/highlights/highlight-copy-button';
import type { HighlightCopyFieldProps } from '@/types/highlight-component.types';

/** One piece of publishing text, in its own language and direction, with its copy button. */
export function HighlightCopyField({
  label,
  copyLabel,
  value,
  language,
  t,
}: HighlightCopyFieldProps): React.ReactElement {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs font-semibold">{label}</span>
        <HighlightCopyButton
          text={value}
          label={copyLabel}
          copiedLabel={t('highlights.clips.copied')}
        />
      </div>
      <div lang={language} className="bg-muted max-h-40 overflow-y-auto rounded-md p-2">
        <BidiPlainText content={value} className="text-foreground text-sm" />
      </div>
    </div>
  );
}
