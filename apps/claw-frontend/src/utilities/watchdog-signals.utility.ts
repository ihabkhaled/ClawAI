import {
  WATCHDOG_SIGNAL_BOT_CLASS_KEYS,
  WATCHDOG_SIGNAL_CHANGE_KEYS,
  WATCHDOG_SIGNAL_LAYER_KEYS,
} from '../constants/watchdog-signals.constants';
import type { TranslateFunction } from '../types/i18n.types';
import type {
  WatchdogSignalCell,
  WatchdogSignalSection,
  WatchdogSignalsData,
} from '../types/watchdog-signals.types';

import { formatDateTimeSafe } from './date.utility';

const EMPTY = '—';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value.filter(isRecord) as T[]) : [];
}

function part(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/** Throws on an answer that is not the signals body, so the page shows an error and not "all quiet". */
export function normaliseWatchdogSignals(raw: unknown): WatchdogSignalsData {
  if (!isRecord(raw) || !Array.isArray(raw['decoys'])) {
    throw new Error('unexpected signals response');
  }
  const rateLimits = part(raw['rateLimits']);
  const bots = part(raw['bots']);
  const feed = part(raw['signInFeed']);
  const scan = raw['responseScan'];
  return {
    decoys: list(raw['decoys']),
    sessions: list(raw['sessions']),
    accounts: list(raw['accounts']),
    signInFeed: {
      lastSuccessAt: typeof feed['lastSuccessAt'] === 'string' ? feed['lastSuccessAt'] : null,
      error: typeof feed['error'] === 'string' ? feed['error'] : null,
    },
    secrets: list(raw['secrets']),
    responseScan: isRecord(scan) ? (scan as WatchdogSignalsData['responseScan']) : null,
    rateLimits: { budgets: list(rateLimits['budgets']), addresses: list(rateLimits['addresses']) },
    bots: {
      classes: list(bots['classes']),
      names: list(bots['names']),
      addresses: list(bots['addresses']),
    },
    outbound: list(raw['outbound']),
  };
}

const text = (value: string | number | null): WatchdogSignalCell => ({
  text: value === null || value === '' ? EMPTY : String(value),
});
const time = (value: string | null): WatchdogSignalCell =>
  text(value === null ? null : formatDateTimeSafe(value));
const address = (value: string | null): WatchdogSignalCell =>
  value === null ? text(null) : { text: value, address: value };
const change = (from: string | null, to: string | null): WatchdogSignalCell =>
  text(from === to ? to : `${from || EMPTY} → ${to || EMPTY}`);

function label(
  keys: Readonly<Record<string, string>>,
  value: string,
  t: TranslateFunction,
): string {
  const key = keys[value];
  return key === undefined ? value : t(key);
}

function rows<T>(
  items: readonly T[],
  cells: (item: T) => WatchdogSignalCell[],
): WatchdogSignalSection['rows'] {
  return items.map((item, index) => ({ key: String(index), cells: cells(item) }));
}

function feedNote(data: WatchdogSignalsData, t: TranslateFunction): string | undefined {
  const { error, lastSuccessAt } = data.signInFeed;
  if (error !== null) {
    return t('adminWatchdog.signals.notes.feedError', { detail: error });
  }
  return lastSuccessAt === null ? t('adminWatchdog.signals.notes.feedWaiting') : undefined;
}

function scanNote(data: WatchdogSignalsData, t: TranslateFunction): string {
  const scan = data.responseScan;
  return scan === null
    ? t('adminWatchdog.signals.notes.scanNever')
    : t('adminWatchdog.signals.notes.scanLast', {
        time: formatDateTimeSafe(scan.lastRunAt),
        count: scan.checked,
      });
}

function accountSections(data: WatchdogSignalsData, t: TranslateFunction): WatchdogSignalSection[] {
  const note = feedNote(data, t);
  const yesNo = (value: boolean): WatchdogSignalCell => text(t(value ? 'common.yes' : 'common.no'));
  return [
    {
      id: 'accounts',
      note,
      columns: ['account', 'failed', 'succeeded', 'addresses', 'lastFailed', 'lastSucceeded'],
      rows: rows(data.accounts, (row) => [
        text(row.account),
        text(row.failed),
        text(row.succeeded),
        text(row.addresses),
        time(row.lastFailedAt),
        time(row.lastSucceededAt),
      ]),
    },
    {
      id: 'sessions',
      note,
      columns: ['when', 'account', 'changed', 'address', 'country', 'program', 'alerted'],
      rows: rows(data.sessions, (row) => [
        time(row.at),
        text(row.account),
        text(row.changes.map((item) => label(WATCHDOG_SIGNAL_CHANGE_KEYS, item, t)).join(', ')),
        change(row.fromAddress, row.toAddress),
        change(row.fromCountry, row.toCountry),
        change(row.fromProgram, row.toProgram),
        yesNo(row.alerted),
      ]),
    },
  ];
}

function trafficSections(data: WatchdogSignalsData, t: TranslateFunction): WatchdogSignalSection[] {
  const botClass = (value: string): WatchdogSignalCell =>
    text(label(WATCHDOG_SIGNAL_BOT_CLASS_KEYS, value, t));
  return [
    {
      id: 'rateAddresses',
      columns: ['address', 'budget', 'times'],
      rows: rows(data.rateLimits.addresses, (row) => [
        address(row.address),
        text(row.budget),
        text(row.count),
      ]),
    },
    {
      id: 'rateBudgets',
      columns: ['budget', 'refusedBy', 'times'],
      rows: rows(data.rateLimits.budgets, (row) => [
        text(row.budget),
        text(label(WATCHDOG_SIGNAL_LAYER_KEYS, row.layer, t)),
        text(row.count),
      ]),
    },
    {
      id: 'botClasses',
      columns: ['visitorType', 'requests'],
      rows: rows(data.bots.classes, (row) => [botClass(row.botClass), text(row.count)]),
    },
    {
      id: 'botNames',
      columns: ['visitorType', 'name', 'requests'],
      rows: rows(data.bots.names, (row) => [
        botClass(row.botClass),
        text(row.name),
        text(row.count),
      ]),
    },
    {
      id: 'botAddresses',
      columns: ['address', 'visitorType', 'name', 'requests'],
      rows: rows(data.bots.addresses, (row) => [
        address(row.address),
        botClass(row.botClass),
        text(row.name),
        text(row.count),
      ]),
    },
  ];
}

/** The tables of the signals page, most urgent first. */
export function buildWatchdogSignalSections(
  data: WatchdogSignalsData,
  t: TranslateFunction,
): WatchdogSignalSection[] {
  return [
    {
      id: 'secrets',
      note: scanNote(data, t),
      columns: ['when', 'keyType', 'where', 'confirmed'],
      rows: rows(data.secrets, (row) => [
        time(row.at),
        text(row.shape),
        text(row.where),
        text(t(row.verified ? 'common.yes' : 'common.no')),
      ]),
    },
    {
      id: 'outbound',
      columns: ['when', 'service', 'destination', 'attacker', 'attackRequest'],
      rows: rows(data.outbound, (row) => [
        time(row.at),
        text(row.containerName),
        text(`${row.remoteAddress}:${row.remotePort}`),
        address(row.attackAddress),
        text(row.attackRequest),
      ]),
    },
    {
      id: 'decoys',
      columns: ['when', 'address', 'request', 'program'],
      rows: rows(data.decoys, (row) => [
        time(row.at),
        address(row.address),
        text(`${row.method} ${row.path}`),
        text(row.userAgent),
      ]),
    },
    ...accountSections(data, t),
    ...trafficSections(data, t),
  ];
}
