import {
  SPEECH_COST_COUNT_COLUMNS,
  SPEECH_COST_SOURCE_LABEL_KEYS,
} from '@/constants/speech-cost.constants';
import type {
  SpeechCostCard,
  SpeechCostReport,
  SpeechCostTableRow,
  SpeechCostTableView,
  SpeechCostTotals,
  SpeechCostTranslate,
} from '@/types/speech-cost.types';
import { formatMicroUsd } from '@/utilities/credit.utility';

const formatCount = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale).format(value);

/** A UTC calendar day, written the reader's way and never shifted by their time zone. */
function formatDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

export function toSpeechCostCards(
  totals: SpeechCostTotals,
  t: SpeechCostTranslate,
  locale: string,
): SpeechCostCard[] {
  const notes = [
    ...(totals.estimatedCalls > 0
      ? [
          t('speechCosts.totals.estimatedCost', {
            cost: formatMicroUsd(totals.estimatedCostMicroUsd, locale),
          }),
        ]
      : []),
    ...(totals.unknownCostCalls > 0
      ? [
          t('speechCosts.totals.unknownCalls', {
            count: formatCount(totals.unknownCostCalls, locale),
          }),
        ]
      : []),
  ];
  return [
    {
      id: 'cost',
      label: t('speechCosts.totals.cost'),
      value: formatMicroUsd(totals.costMicroUsd, locale),
      notes,
    },
    ...SPEECH_COST_COUNT_COLUMNS.map(({ field, labelKey }) => ({
      id: field,
      label: t(labelKey),
      value: formatCount(totals[field], locale),
      notes: [],
    })),
  ];
}

function toRow(
  totals: SpeechCostTotals,
  label: string,
  isTechnical: boolean,
  locale: string,
): SpeechCostTableRow {
  return {
    key: label,
    label,
    isTechnical,
    cells: [
      formatMicroUsd(totals.costMicroUsd, locale),
      ...SPEECH_COST_COUNT_COLUMNS.map(({ field }) => formatCount(totals[field], locale)),
    ],
  };
}

/** The four breakdowns, ready to draw; the server already ordered their rows. */
export function toSpeechCostTables(
  report: SpeechCostReport,
  t: SpeechCostTranslate,
  locale: string,
): SpeechCostTableView[] {
  const columns = [
    t('speechCosts.totals.cost'),
    ...SPEECH_COST_COUNT_COLUMNS.map(({ labelKey }) => t(labelKey)),
  ];
  const table = (id: string, heading: string, rows: SpeechCostTableRow[]): SpeechCostTableView => ({
    id,
    title: t(`speechCosts.tables.${id}`),
    labelHeading: t(`speechCosts.tables.${heading}`),
    columns,
    rows,
  });
  return [
    table(
      'byDay',
      'day',
      report.byDay.map((row) => toRow(row, formatDay(row.day, locale), false, locale)),
    ),
    table(
      'bySource',
      'source',
      report.bySource.map((row) => {
        const key = SPEECH_COST_SOURCE_LABEL_KEYS[row.source];
        return toRow(row, key === undefined ? row.source : t(key), key === undefined, locale);
      }),
    ),
    table(
      'byProvider',
      'provider',
      report.byProvider.map((row) => toRow(row, row.provider, true, locale)),
    ),
    table(
      'byModel',
      'model',
      report.byModel.map((row) => toRow(row, `${row.provider} · ${row.model}`, true, locale)),
    ),
  ];
}
