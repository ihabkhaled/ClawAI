import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogSeverityPill } from '@/components/admin/watchdog/watchdog-severity-pill';
import { WatchdogVerdictPill } from '@/components/admin/watchdog/watchdog-verdict-pill';
import { Button } from '@/components/ui/button';
import {
  WATCHDOG_EVIDENCE_MAX_CHARS,
  WATCHDOG_TABLE_CLASSES,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogEventRowProps } from '@/types/watchdog-explorer.types';
import { formatDateTimeSafe } from '@/utilities';
import {
  formatWatchdogEvidence,
  translateWatchdogValue,
} from '@/utilities/watchdog-explorer-format.utility';

/** One event: seven cells and, when expanded, its evidence as plain text (never markup, cut to a fixed length). */
export function WatchdogEventRow({
  event,
  isExpanded,
  onToggle,
  t,
}: WatchdogEventRowProps): ReactElement {
  const evidence = formatWatchdogEvidence(event.evidence);
  const panelId = `watchdog-evidence-${event.id}`;
  const Chevron = isExpanded ? ChevronDown : ChevronRight;
  const cell = WATCHDOG_TABLE_CLASSES.cell;
  return (
    <>
      <tr className={WATCHDOG_TABLE_CLASSES.row} data-testid="watchdog-event-row">
        <td className={cell} data-label={t('adminWatchdog.explorer.col.time')}>
          <time dateTime={event.detectedAt}>{formatDateTimeSafe(event.detectedAt)}</time>
        </td>
        <td className={cell} data-label={t('adminWatchdog.explorer.col.severity')}>
          <WatchdogSeverityPill severity={event.severity} t={t} />
        </td>
        <td className={cell} data-label={t('adminWatchdog.pages.facet.verdict')}>
          <WatchdogVerdictPill verdict={event.verdict} t={t} />
        </td>
        <td className={cell} data-label={t('adminWatchdog.explorer.col.domain')}>
          {translateWatchdogValue(t, 'adminWatchdog.heartbeats.domains', event.domain)}
        </td>
        <td
          className={`${cell} break-all`}
          data-label={t('adminWatchdog.explorer.col.source')}
          dir="auto"
        >
          {event.source}
        </td>
        <td
          className={`${cell} break-all`}
          data-label={t('adminWatchdog.explorer.col.kind')}
          dir="auto"
        >
          {event.kind}
        </td>
        <td className={cell} data-label={t('adminWatchdog.explorer.col.summary')}>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <span dir="auto" className="break-words">
              {event.summary}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onToggle(event.id)}
              aria-expanded={isExpanded}
              aria-controls={panelId}
              className="text-primary touch:min-h-11 h-auto gap-1 px-1 text-xs"
            >
              <Chevron className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              {t(
                isExpanded
                  ? 'adminWatchdog.explorer.table.hideEvidence'
                  : 'adminWatchdog.explorer.table.showEvidence',
              )}
            </Button>
          </div>
        </td>
      </tr>
      {isExpanded ? (
        <tr className={WATCHDOG_TABLE_CLASSES.detailRow} data-testid="watchdog-event-evidence">
          <td colSpan={7} className={WATCHDOG_TABLE_CLASSES.detailCell} id={panelId}>
            <p className="text-muted-foreground mb-1 text-xs font-semibold">
              {t('adminWatchdog.explorer.table.evidence')}
            </p>
            {evidence.text === '' ? (
              <p className="text-muted-foreground text-sm">
                {t('adminWatchdog.explorer.table.noEvidence')}
              </p>
            ) : (
              <pre
                dir="ltr"
                className="bg-muted max-h-72 overflow-auto rounded-md p-2 font-mono text-xs break-all whitespace-pre-wrap"
              >
                {evidence.text}
              </pre>
            )}
            {evidence.truncated ? (
              <p className="text-muted-foreground mt-1 text-xs">
                {t('adminWatchdog.explorer.table.evidenceTruncated', {
                  max: WATCHDOG_EVIDENCE_MAX_CHARS,
                })}
              </p>
            ) : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}
