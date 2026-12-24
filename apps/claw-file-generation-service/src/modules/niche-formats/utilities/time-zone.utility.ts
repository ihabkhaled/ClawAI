import {
  DAY_MS,
  MINUTE_MS,
  WEEKDAYS,
  ZONE_FIRST_YEAR,
  ZONE_LAST_YEAR,
  ZONE_YEARS_AHEAD,
} from '../constants/niche.constants';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { ZoneTransition } from '../types/niche.types';

export function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    throw NicheError.failed(NicheReason.UNKNOWN_TIME_ZONE);
  }
}

export function offsetMinutes(formatter: Intl.DateTimeFormat, atMs: number): number {
  const parts = new Map(formatter.formatToParts(atMs).map((part) => [part.type, part.value]));
  const local = Date.UTC(
    Number(parts.get('year')),
    Number(parts.get('month')) - 1,
    Number(parts.get('day')),
    Number(parts.get('hour')),
    Number(parts.get('minute')),
  );
  return Math.round((local - atMs) / MINUTE_MS);
}

/** The instant of a wall-clock time (given as if it were UTC) in the zone. */
export function zonedToUtc(formatter: Intl.DateTimeFormat, wallMs: number): number {
  const first = wallMs - offsetMinutes(formatter, wallMs) * MINUTE_MS;
  return wallMs - offsetMinutes(formatter, first) * MINUTE_MS;
}

/** Every clock change from one new year to the next, to the half hour some zones use. */
function yearTransitions(formatter: Intl.DateTimeFormat, year: number): ZoneTransition[] {
  const found: ZoneTransition[] = [];
  const end = Date.UTC(year + 1, 0, 1);
  let before = offsetMinutes(formatter, Date.UTC(year, 0, 1));
  for (let day = Date.UTC(year, 0, 1); day < end; day += DAY_MS) {
    const after = offsetMinutes(formatter, day + DAY_MS);
    if (after !== before) {
      let at = day;
      while (offsetMinutes(formatter, at) === before) {
        at += 30 * MINUTE_MS;
      }
      found.push({ atMs: at, fromMinutes: before, toMinutes: after });
    }
    before = after;
  }
  return found;
}

export function formatStamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replaceAll('-', '').replaceAll(':', '');
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const value = Math.abs(minutes);
  const hours = String(Math.floor(value / 60)).padStart(2, '0');
  return `${sign}${hours}${String(value % 60).padStart(2, '0')}`;
}

/** The clock time shown just before the change, read as if UTC. */
function localTime(transition: ZoneTransition): Date {
  return new Date(transition.atMs + transition.fromMinutes * MINUTE_MS);
}

/** "The second", "the last": what the day of a change can be called in its month. */
function weekdayPlaces(local: Date): number[] {
  const isLast = new Date(local.getTime() + 7 * DAY_MS).getUTCMonth() !== local.getUTCMonth();
  return [...(isLast ? [-1] : []), Math.ceil(local.getUTCDate() / 7)];
}

/** Month, weekday, clock time and offsets: the part of a change that a yearly rule repeats. */
function changeShape(transition: ZoneTransition): string {
  const local = localTime(transition);
  return [
    local.getUTCMonth(),
    local.getUTCDay(),
    local.getUTCHours() * 60 + local.getUTCMinutes(),
    transition.fromMinutes,
    transition.toMinutes,
  ].join(' ');
}

/** The yearly rule of each change of `years[0]`, or null when a later year does not follow it. */
function yearlyRules(years: readonly ZoneTransition[][]): string[] | null {
  const [first = [], ...later] = years;
  const rules = first.map((transition, index) => {
    const local = localTime(transition);
    const same = later.map((year) => year.at(index));
    const place = weekdayPlaces(local).find((candidate) =>
      same.every(
        (other) =>
          other !== undefined &&
          changeShape(other) === changeShape(transition) &&
          weekdayPlaces(localTime(other)).includes(candidate),
      ),
    );
    return place === undefined
      ? null
      : `RRULE:FREQ=YEARLY;BYMONTH=${String(local.getUTCMonth() + 1)};BYDAY=${String(place)}${WEEKDAYS[local.getUTCDay()] ?? 'SU'}`;
  });
  const isRegular = later.every((year) => year.length === first.length);
  return isRegular && rules.every((rule) => rule !== null) ? rules : null;
}

function observance(
  start: number,
  fromMinutes: number,
  toMinutes: number,
  rule: string | undefined,
): string[] {
  const kind = toMinutes > fromMinutes ? 'DAYLIGHT' : 'STANDARD';
  return [
    `BEGIN:${kind}`,
    `DTSTART:${formatStamp(start)}`,
    ...(rule === undefined ? [] : [rule]),
    `TZOFFSETFROM:${formatOffset(fromMinutes)}`,
    `TZOFFSETTO:${formatOffset(toMinutes)}`,
    `END:${kind}`,
  ];
}

/**
 * The VTIMEZONE block a recurring event needs so it keeps its wall-clock time across DST. It starts
 * the year before the first event, so an event in January has a change before it. A zone whose changes
 * follow no yearly rule (Ramadan in Morocco) gets each of them written out.
 */
export function timeZoneBlock(timeZone: string, firstYear: number, lastYear: number): string[] {
  const formatter = zoneFormatter(timeZone);
  // An event of the year 0001 or 9999 must not make this walk every day in between.
  const inRange = (year: number): number =>
    Math.min(Math.max(year, ZONE_FIRST_YEAR), ZONE_LAST_YEAR);
  const start = inRange(firstYear) - 1;
  const years = Array.from(
    { length: inRange(lastYear) + ZONE_YEARS_AHEAD - start + 1 },
    (_, index) => yearTransitions(formatter, start + index),
  );
  const rules = yearlyRules(years);
  const offset = offsetMinutes(formatter, Date.UTC(start, 0, 1));
  const changes = rules === null ? years.flat() : (years[0] ?? []);
  const observances = changes.flatMap((change, index) =>
    observance(localTime(change).getTime(), change.fromMinutes, change.toMinutes, rules?.at(index)),
  );
  // Without a rule the time before the first change needs a line of its own.
  const before =
    rules === null || changes.length === 0
      ? observance(Date.UTC(start, 0, 1), offset, offset, undefined)
      : [];
  return ['BEGIN:VTIMEZONE', `TZID:${timeZone}`, ...before, ...observances, 'END:VTIMEZONE'];
}
