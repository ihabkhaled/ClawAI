import { WatchdogEvidenceMatchReason } from '@/enums/watchdog-evidence-match.enum';
import { WatchdogEvidenceReason } from '@/enums/watchdog-evidence-reason.enum';
import { WatchdogEvidenceState } from '@/enums/watchdog-evidence-state.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  WatchdogDetailField,
  WatchdogLogEvidence,
  WatchdogLogRow,
  WatchdogLogSource,
} from '@/types/watchdog-attack.types';

const STATE_KEYS = {
  [WatchdogEvidenceState.NOT_TAKEN]: 'adminWatchdog.attack.logs.state.notTaken',
  [WatchdogEvidenceState.PENDING]: 'adminWatchdog.attack.logs.state.collecting',
  [WatchdogEvidenceState.COLLECTING]: 'adminWatchdog.attack.logs.state.collecting',
  [WatchdogEvidenceState.COLLECTED]: 'adminWatchdog.attack.logs.state.collected',
  [WatchdogEvidenceState.PARTIAL]: 'adminWatchdog.attack.logs.state.partial',
  [WatchdogEvidenceState.UNAVAILABLE]: 'adminWatchdog.attack.logs.state.unavailable',
  [WatchdogEvidenceState.SKIPPED]: 'adminWatchdog.attack.logs.state.skipped',
} as const;

const REASON_KEYS = {
  [WatchdogEvidenceReason.NOT_CONFIGURED]: 'adminWatchdog.attack.logs.reason.notConfigured',
  [WatchdogEvidenceReason.SERVICE_UNREACHABLE]:
    'adminWatchdog.attack.logs.reason.serviceUnreachable',
  [WatchdogEvidenceReason.TIMEOUT]: 'adminWatchdog.attack.logs.reason.timeout',
  [WatchdogEvidenceReason.BAD_RESPONSE]: 'adminWatchdog.attack.logs.reason.badResponse',
  [WatchdogEvidenceReason.HOURLY_CAP]: 'adminWatchdog.attack.logs.reason.hourlyCap',
  [WatchdogEvidenceReason.TOO_OLD]: 'adminWatchdog.attack.logs.reason.tooOld',
  [WatchdogEvidenceReason.STORE_ERROR]: 'adminWatchdog.attack.logs.reason.storeError',
} as const;

const MATCH_KEYS = {
  [WatchdogEvidenceMatchReason.REQUEST_ID]: 'adminWatchdog.attack.logs.match.requestId',
  [WatchdogEvidenceMatchReason.SOURCE_ADDRESS]: 'adminWatchdog.attack.logs.match.sourceAddress',
  [WatchdogEvidenceMatchReason.SERVICE_ERROR]: 'adminWatchdog.attack.logs.match.serviceError',
} as const;

/** A finished snapshot with no lines is "nothing matched", which is not the same as collected. */
export function getWatchdogEvidenceStateKey({ state, rows }: WatchdogLogEvidence) {
  return state === WatchdogEvidenceState.COLLECTED && rows.length === 0
    ? ('adminWatchdog.attack.logs.state.empty' as const)
    : STATE_KEYS[state];
}

export function getWatchdogEvidenceReasonKey(reason: WatchdogEvidenceReason) {
  return REASON_KEYS[reason];
}

export function getWatchdogEvidenceMatchKey(match: WatchdogEvidenceMatchReason) {
  return MATCH_KEYS[match];
}

/** One group per source, in the order the service ranked them; lines inside oldest first. */
export function groupWatchdogLogRows(rows: readonly WatchdogLogRow[]): WatchdogLogSource[] {
  const groups = new Map<string, WatchdogLogRow[]>();
  for (const row of rows) {
    groups.set(row.service, [...(groups.get(row.service) ?? []), row]);
  }
  return [...groups].map(([service, group]) => ({
    service,
    rows: [...group].sort((a, b) => Date.parse(a.time) - Date.parse(b.time)),
  }));
}

/** Only what the line has: a database line has no method or path. */
export function getWatchdogLogRowFields(
  t: TranslateFunction,
  row: WatchdogLogRow,
): WatchdogDetailField[] {
  const who = [row.username, row.email, row.userId].filter((part) => part !== null).join(' · ');
  const fields: [string, string | null][] = [
    [t('adminWatchdog.attack.detail.who'), who === '' ? null : who],
    [t('adminWatchdog.attack.detail.address'), row.ip],
    [t('adminWatchdog.attack.detail.method'), row.method],
    [t('adminWatchdog.attack.detail.path'), row.route],
    [t('adminWatchdog.attack.detail.status'), row.status === null ? null : String(row.status)],
    [t('adminWatchdog.attack.detail.requestId'), row.requestId],
    [t('adminWatchdog.attack.logs.code'), row.code],
    [t('adminWatchdog.attack.logs.statement'), row.statement],
  ];
  return fields.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]));
}
