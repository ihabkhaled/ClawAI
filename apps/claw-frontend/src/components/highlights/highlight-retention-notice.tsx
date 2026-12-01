import type { HighlightRetentionNoticeProps } from '@/types/highlight-component.types';
import { pluralText } from '@/utilities/plural-text.utility';

/** Said before paying and while a job runs: how long the results last, and what happens after. */
export function HighlightRetentionNotice({
  hours,
  t,
  locale,
}: HighlightRetentionNoticeProps): React.ReactElement | null {
  // A server older than this screen sends no hours (a rolling deploy): say nothing, not "{count}".
  if (!Number.isFinite(hours)) {
    return null;
  }
  return (
    <p
      role="note"
      data-testid="highlight-retention-notice"
      className="border-warning/40 bg-warning/10 rounded-lg border p-3 text-start text-sm"
    >
      {pluralText(t, locale, 'highlights.retention.notice', hours)}
    </p>
  );
}
