import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReactElement } from 'react';

import { WatchdogAddressLink } from '@/components/admin/watchdog/watchdog-address-link';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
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
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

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
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <WatchdogVerdictPill verdict={event.verdict} t={t} />
            <WatchdogOutcomePill outcome={event.outcome} kind={event.kind} t={t} />
          </div>
        </td>
        <td className={cell} data-label={t('adminWatchdog.explorer.col.domain')}>
          {translateWatchdogValue(t, 'adminWatchdog.heartbeats.domains', event.domain)}
        </td>
        {/* `dir` sits inside the cell: on the cell it also flips the card label in a right-to-left page. */}
        <td
          className={`${cell} touch:min-w-0 min-w-32 break-all`}
          data-label={t('adminWatchdog.explorer.col.source')}
        >
          <bdi>
            <WatchdogAddressLink address={event.source} fallback={event.source} />
          </bdi>
        </td>
        <td
          className={`${cell} touch:min-w-0 min-w-36`}
          data-label={t('adminWatchdog.explorer.col.kind')}
        >
          <bdi className="touch:[overflow-wrap:anywhere] min-w-0 [overflow-wrap:break-word]">
            {getWatchdogKindTitle(t, event.kind)}
          </bdi>
        </td>
        <td
          className={`${cell} touch:min-w-0 min-w-48`}
          data-label={t('adminWatchdog.explorer.col.summary')}
        >
          <div className="touch:flex-1 flex min-w-0 flex-col items-start gap-1">
            <span dir="auto" className="max-w-full [overflow-wrap:anywhere]">
              {event.summary}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onToggle(event.id)}
              aria-expanded={isExpanded}
              aria-controls={isExpanded ? panelId : undefined}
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
              // No scroll box of its own: the text wraps and is cut to a fixed length, so nothing
              // is hidden from someone who cannot scroll it with a keyboard.
              <pre
                dir="ltr"
                className="bg-muted rounded-md p-2 font-mono text-xs break-all whitespace-pre-wrap"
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
