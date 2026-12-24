import {
  CLOCK,
  ISO_DAY,
  MONTH_LOCALES,
  NAMED_DAY,
  NAMED_MONTH,
  NUMERIC_DAY,
} from '../date.constants';
import type { WrittenDay } from '../date.types';
import type { Cell } from '../data.types';
import { plainText } from './cell.utility';

/** Month names, long and short, as the app's languages write them alone and inside a date. */
function monthNames(): Map<string, number> {
  const names = new Map<string, number>();
  for (const locale of MONTH_LOCALES) {
    for (const month of ['long', 'short'] as const) {
      for (const day of [undefined, 'numeric'] as const) {
        const format = new Intl.DateTimeFormat(`${locale}-u-ca-gregory-nu-latn`, {
          month,
          day,
          timeZone: 'UTC',
        });
        for (let index = 0; index < 12; index += 1) {
          const parts = format.formatToParts(Date.UTC(2024, index, 15));
          const name = parts.find((part) => part.type === 'month')?.value ?? '';
          const key = name.toLowerCase().replace(/\.$/, '');
          if (!/\d/.test(key) && !names.has(key)) {
            names.set(key, index + 1);
          }
        }
      }
    }
  }
  return names;
}

let knownMonths: Map<string, number> | undefined;

function monthOf(name: string): number | undefined {
  knownMonths ??= monthNames();
  return knownMonths.get(name.toLowerCase().replace(/\.$/, ''));
}

/** Milliseconds since midnight, or null when the hours or minutes cannot be. */
function clockOf(text: string): number | null {
  const [, hourText = '', minutes = '', seconds = '0', half = ''] = CLOCK.exec(text) ?? [];
  const hour = Number(hourText);
  const isTwelve = half !== '';
  if (Number(minutes) > 59 || Number(seconds) > 59 || hour > (isTwelve ? 12 : 23)) {
    return null;
  }
  const isAfternoon = /^[pم]/i.test(half);
  const hours = isTwelve ? (hour % 12) + (isAfternoon ? 12 : 0) : hour;
  return ((hours * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
}

/** The numbers of a written day. `first` and `second` are day and month in an order still unknown. */
function dayParts(text: string): Omit<WrittenDay, 'clock'> | null {
  const iso = ISO_DAY.exec(text);
  if (iso !== null) {
    return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]), isOpen: false };
  }
  const numeric = NUMERIC_DAY.exec(text);
  if (numeric !== null) {
    const [, first = '', second = '', yearText = ''] = numeric;
    // Two digits: up to 69 is this century, as spreadsheets read it.
    const century = Number(yearText) < 70 ? 2000 : 1900;
    const year = yearText.length === 2 ? century + Number(yearText) : Number(yearText);
    return { year, month: Number(second), day: Number(first), isOpen: true };
  }
  const named = NAMED_DAY.exec(text);
  const [, day, name, year] = named ?? [];
  const [, otherName, otherDay, otherYear] = NAMED_MONTH.exec(text) ?? [];
  const month = monthOf(name ?? otherName ?? '');
  return month === undefined
    ? null
    : { year: Number(year ?? otherYear), month, day: Number(day ?? otherDay), isOpen: false };
}

function writtenDay(cell: Cell): WrittenDay | null {
  if (typeof cell !== 'string') {
    return null;
  }
  const text = plainText(cell);
  const [clockText = ''] = CLOCK.exec(text) ?? [];
  const parts = dayParts(text.slice(0, text.length - clockText.length).replace(/[\sT,]+$/, ''));
  const clock = clockText === '' ? 0 : clockOf(clockText);
  return parts === null || clock === null ? null : { ...parts, clock };
}

function timeOf(day: WrittenDay, isMonthFirst: boolean): number | null {
  const swap = day.isOpen && isMonthFirst;
  const month = swap ? day.day : day.month;
  const dayOfMonth = swap ? day.month : day.day;
  const date = new Date(Date.UTC(day.year, month - 1, dayOfMonth));
  const isReal = date.getUTCMonth() === month - 1 && date.getUTCDate() === dayOfMonth;
  return isReal ? date.getTime() + day.clock : null;
}

/**
 * The moments people wrote in one column; null where there is none. The whole column decides whether
 * the day or the month comes first. When nothing tells, the day does.
 */
export function readDates(cells: readonly Cell[]): (number | null)[] {
  const days = cells.map((cell) => writtenDay(cell));
  const open = days.filter((day) => day?.isOpen === true);
  const isMonthFirst =
    open.some((day) => (day?.month ?? 0) > 12) && !open.some((day) => (day?.day ?? 0) > 12);
  return cells.map((cell, index) => {
    const day = days.at(index) ?? null;
    if (cell instanceof Date) {
      return cell.getTime();
    }
    return day === null ? null : timeOf(day, isMonthFirst);
  });
}
