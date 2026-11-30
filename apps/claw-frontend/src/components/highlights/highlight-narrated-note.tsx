import type { HighlightNarratedNoteProps } from '@/types/highlight-component.types';

/** The honest label (owner decision 2026-11-30): where clips work well and where they may not. */
export function HighlightNarratedNote({ t }: HighlightNarratedNoteProps): React.ReactElement {
  return (
    <p role="note" className="border-warning/40 bg-warning/10 rounded-lg border p-3 text-sm">
      {t('highlights.wizard.narratedNote')}
    </p>
  );
}
