/* oxlint-disable security/detect-object-injection -- indexes are positions inside lists this file sized itself; keys come from closed tables */
import {
  COUNT_UP_EASING,
  ITEM_KEYS,
  KIND_WORDS,
  LABEL_KEYS,
  NUMBER_RUN,
  POINT_LIST_KEYS,
  THOUSANDS_GROUP,
  VALUE_KEYS,
} from './scene-internal.constants';
import { MAX_CHART_POINTS, MAX_ROWS } from './scene.constants';
import { ChartKind, SceneWarning } from './scene.enums';
import type { ChartData, ChartPoint, ParsedNumber, Reader } from './scene.types';
import { cleanText } from './scene-text.utility';

function asRecord(value: unknown): Reader | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Reader)
    : undefined;
}

function firstText(record: Reader, keys: readonly string[]): string {
  for (const key of keys) {
    const found = record[key];
    if (typeof found === 'string' || typeof found === 'number') {
      const text = cleanText(String(found));
      if (text !== '') {
        return text;
      }
    }
  }
  return '';
}

/** A list a model wrote: strings, or objects with a text-like field. Empty ones are dropped. */
export function itemTexts(raw: unknown, warnings: Set<SceneWarning>, limit = MAX_ROWS): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const texts = (raw as unknown[])
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number') {
        return cleanText(String(item));
      }
      const record = asRecord(item);
      return record ? firstText(record, ITEM_KEYS) : '';
    })
    .filter((text) => text !== '');
  if (texts.length > limit) {
    warnings.add(SceneWarning.ITEMS_CUT);
  }
  return texts.slice(0, limit);
}

function toNumber(raw: unknown): number | undefined {
  const value = typeof raw === 'string' ? Number(raw.trim().replaceAll(',', '')) : raw;
  return typeof value === 'number' && Number.isFinite(value) && raw !== '' ? value : undefined;
}

function pointsFromList(list: readonly unknown[]): ChartPoint[] {
  const points: ChartPoint[] = [];
  for (const entry of list) {
    const record = asRecord(entry);
    const value = record
      ? toNumber(VALUE_KEYS.map((key) => record[key]).find((v) => v !== undefined))
      : undefined;
    if (record && value !== undefined) {
      points.push({ label: firstText(record, LABEL_KEYS), value });
    }
  }
  return points;
}

function pointsFromColumns(record: Reader): ChartPoint[] {
  const labels: unknown = record['labels'];
  const values: unknown = record['values'];
  if (!Array.isArray(values)) {
    return [];
  }
  const points: ChartPoint[] = [];
  for (const [index, raw] of (values as unknown[]).entries()) {
    const value = toNumber(raw);
    const label = Array.isArray(labels) ? (labels as unknown[])[index] : undefined;
    if (value !== undefined) {
      points.push({ label: cleanText(typeof label === 'string' ? label : ''), value });
    }
  }
  return points;
}

/** Reads a chart a model described. Shapes accepted: `points`/`data` as `{label, value}` rows, or `labels` with `values`. */
export function readChart(raw: unknown, warnings: Set<SceneWarning>): ChartData | undefined {
  const record = asRecord(raw);
  if (!record) {
    return undefined;
  }
  const list = POINT_LIST_KEYS.map((key) => record[key]).find((found) => Array.isArray(found));
  const all = Array.isArray(list) ? pointsFromList(list as unknown[]) : pointsFromColumns(record);
  if (all.length === 0) {
    return undefined;
  }
  if (all.length > MAX_CHART_POINTS) {
    warnings.add(SceneWarning.CHART_CUT);
  }
  const kindWord = firstText(record, ['kind', 'type']).toLowerCase();
  return {
    kind: KIND_WORDS.get(kindWord) ?? ChartKind.BAR,
    points: all.slice(0, MAX_CHART_POINTS),
    unit: firstText(record, ['unit']),
  };
}

function formatterFor(language: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(`${language}-u-nu-latn`, options);
  } catch {
    return new Intl.NumberFormat('en', options);
  }
}

function rawText(raw: unknown): string {
  if (typeof raw === 'number') {
    return String(raw);
  }
  return typeof raw === 'string' ? cleanText(raw) : '';
}

function fractionDigits(size: number): number {
  if (size < 10) {
    return 2;
  }
  return size < 1000 ? 1 : 0;
}

/** Digits stay Western so every language reads the same chart; grouping follows the language. */
export function formatNumber(value: number, language: string): string {
  const size = Math.abs(value);
  return formatterFor(language, {
    maximumFractionDigits: fractionDigits(size),
    notation: size >= 1_000_000 ? 'compact' : 'standard',
  }).format(value);
}

/** Splits `$1,250.5M` into its words and its amount, or says it is not a number at all. */
export function parseNumber(raw: unknown): ParsedNumber | undefined {
  const text = rawText(raw);
  const run = NUMBER_RUN.exec(text);
  if (!run) {
    return undefined;
  }
  const core = run[0].replace(/[.,]+$/u, '');
  const sign = core.startsWith('-') ? -1 : 1;
  const digits = core.replace(/^[-+]/u, '');
  const lastDot = digits.lastIndexOf('.');
  const lastComma = digits.lastIndexOf(',');
  const separator = Math.max(lastDot, lastComma);
  const grouping = THOUSANDS_GROUP.test(digits);
  const decimalAt = grouping || separator < 0 ? -1 : separator;
  const integerPart = (decimalAt < 0 ? digits : digits.slice(0, decimalAt)).replaceAll(
    /[.,]/gu,
    '',
  );
  const fraction = decimalAt < 0 ? '' : digits.slice(decimalAt + 1);
  const amount = sign * Number(`${integerPart}${fraction === '' ? '' : `.${fraction}`}`);
  if (!Number.isFinite(amount)) {
    return undefined;
  }
  return {
    prefix: text.slice(0, run.index),
    suffix: text.slice(run.index + core.length),
    amount,
    decimals: fraction.length,
    grouped: grouping || /\d[.,]\d{3}/u.test(digits),
  };
}

/** The number as it reads part-way through counting up; at 1 it is exactly what the spec wrote. */
export function countedNumber(
  raw: unknown,
  language: string,
  progress: number,
): { text: string; final: string } {
  const final = rawText(raw);
  const parsed = parseNumber(raw);
  if (!parsed || progress >= 1) {
    return { text: final, final };
  }
  const eased = 1 - (1 - Math.max(0, progress)) ** COUNT_UP_EASING;
  const shown = formatterFor(language, {
    minimumFractionDigits: parsed.decimals,
    maximumFractionDigits: parsed.decimals,
    useGrouping: parsed.grouped,
  }).format(parsed.amount * eased);
  return { text: `${parsed.prefix}${shown}${parsed.suffix}`, final };
}
