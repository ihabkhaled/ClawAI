import { createHash } from 'node:crypto';

import type { z } from 'zod';

import {
  DAY_MS,
  ICS_PRODUCT_ID,
  MINUTE_MS,
  MONTH_WEEKDAY,
  WEEKDAYS,
} from '../constants/niche.constants';
import { NicheNote, NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { calendarSpecSchema } from '../schemas/niche-spec.schemas';
import type { CalendarEvent, NicheBuild } from '../types/niche.types';
import {
  contentParameter,
  countBlocks,
  escapeContentValue,
  joinContentLines,
  parseContentLines,
} from './content-line.utility';
import { assertCount } from './text.utility';
import { formatStamp, timeZoneBlock, zonedToUtc, zoneFormatter } from './time-zone.utility';

/** A real date or date-time, read as if UTC. "2026-02-30" is refused, never rolled over. */
function wallClock(value: string): number {
  const full = value.includes('T') ? value : `${value}T00:00`;
  const ms = Date.parse(`${full}:00Z`);
  if (Number.isNaN(ms) || !new Date(ms).toISOString().startsWith(full)) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  return ms;
}

/** Whether a day is one of `byDay`: any Monday, or the first or last one of its month. */
function isListedDay(byDay: readonly string[], ms: number): boolean {
  const date = new Date(ms);
  const place = Math.ceil(date.getUTCDate() / 7);
  const isLast = new Date(ms + 7 * DAY_MS).getUTCMonth() !== date.getUTCMonth();
  return byDay.some((day) => {
    const [, nth, name] = MONTH_WEEKDAY.exec(day) ?? [];
    return (
      name === WEEKDAYS[date.getUTCDay()] &&
      (nth === undefined || Number(nth) === place || (nth === '-1' && isLast))
    );
  });
}

/**
 * The first moment of the event. "Tuesdays and Thursdays from January 1" starts on the first of those
 * days: a calendar shows DTSTART even when the rule leaves its day out.
 */
function startMs(event: CalendarEvent): number {
  const given = wallClock(event.start);
  const { byDay = [], frequency } = event.recurrence ?? {};
  if (frequency !== 'MONTHLY' && byDay.some((day) => day.length > 2)) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  if (byDay.length === 0) {
    return given;
  }
  let start = given;
  while (!isListedDay(byDay, start)) {
    start += DAY_MS;
  }
  return start;
}

function endMs(event: CalendarEvent, start: number, allDay: boolean): number {
  if (event.end?.includes('T') === allDay) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  // An all-day DTEND is the day after the last day.
  const given = event.end === undefined ? null : wallClock(event.end) + (allDay ? DAY_MS : 0);
  const end = given ?? start + (allDay ? DAY_MS : (event.durationMinutes ?? 60) * 60_000);
  if (end <= start) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  return end;
}

function timeLines(event: CalendarEvent): string[] {
  const allDay = !event.start.includes('T');
  const given = wallClock(event.start);
  const start = startMs(event);
  const end = endMs(event, given, allDay) + start - given;
  if (allDay) {
    const date = (ms: number): string => formatStamp(ms).slice(0, 8);
    return [`DTSTART;VALUE=DATE:${date(start)}`, `DTEND;VALUE=DATE:${date(end)}`];
  }
  // A timed event without a zone would be read differently by every calendar: ask, never guess.
  if (event.timeZone === undefined) {
    throw NicheError.failed(NicheReason.UNKNOWN_TIME_ZONE);
  }
  const formatter = zoneFormatter(event.timeZone);
  if (event.recurrence !== undefined) {
    const zone = contentParameter(event.timeZone);
    return [`DTSTART;TZID=${zone}:${formatStamp(start)}`, `DTEND;TZID=${zone}:${formatStamp(end)}`];
  }
  const startUtc = zonedToUtc(formatter, start);
  return [`DTSTART:${formatStamp(startUtc)}Z`, `DTEND:${formatStamp(startUtc + end - start)}Z`];
}

/** The end of a series: a date for all-day events, else a UTC instant (a date means all that day). */
function untilStamp(event: CalendarEvent, until: string): string {
  const allDay = !event.start.includes('T');
  if ((allDay && until.includes('T')) || event.recurrence?.count !== undefined) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  const wholeDay = !until.includes('T');
  const last = wallClock(until) + (wholeDay ? DAY_MS - MINUTE_MS : 0);
  if (last < startMs(event)) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  if (allDay || event.timeZone === undefined) {
    return formatStamp(last).slice(0, 8);
  }
  // Zones are read to the minute; the last second of the day is added after.
  const lastUtc = zonedToUtc(zoneFormatter(event.timeZone), last) + (wholeDay ? 59_000 : 0);
  return `${formatStamp(lastUtc)}Z`;
}

function reminderLines(event: CalendarEvent): string[] {
  return event.reminderMinutes === undefined
    ? []
    : [
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeContentValue(event.title)}`,
        `TRIGGER:-PT${String(event.reminderMinutes)}M`,
        'END:VALARM',
      ];
}

function recurrenceLines(event: CalendarEvent): string[] {
  const rule = event.recurrence;
  if (rule === undefined) {
    return [];
  }
  const parts = [`FREQ=${rule.frequency}`];
  if (rule.interval !== undefined) {
    parts.push(`INTERVAL=${String(rule.interval)}`);
  }
  if (rule.count !== undefined) {
    parts.push(`COUNT=${String(rule.count)}`);
  }
  if (rule.until !== undefined) {
    parts.push(`UNTIL=${untilStamp(event, rule.until)}`);
  }
  if (rule.byDay !== undefined && rule.byDay.length > 0) {
    parts.push(`BYDAY=${rule.byDay.join(',')}`);
  }
  return [`RRULE:${parts.join(';')}`];
}

function eventLines(event: CalendarEvent, stamp: string): string[] {
  const uid =
    event.uid ??
    `${createHash('sha256').update(JSON.stringify(event)).digest('hex').slice(0, 32)}@claw`;
  const optional = [
    ['LOCATION', event.location],
    ['DESCRIPTION', event.description],
  ].flatMap(([name, value]) =>
    value === undefined ? [] : [`${name ?? ''}:${escapeContentValue(value)}`],
  );
  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    ...timeLines(event),
    ...recurrenceLines(event),
    `SUMMARY:${escapeContentValue(event.title)}`,
    ...optional,
    ...reminderLines(event),
    'END:VEVENT',
  ];
}

/** METHOD:PUBLISH with no organiser or attendees: a calendar entry, never an unsolicited invite. */
export function buildIcs(
  spec: z.infer<typeof calendarSpecSchema>,
  maxEvents: number,
  now: Date = new Date(),
): NicheBuild {
  assertCount(spec.events.length, maxEvents);
  const stamp = `${formatStamp(now.getTime())}Z`;
  const zones = new Map<string, number[]>();
  for (const event of spec.events) {
    if (event.recurrence !== undefined && event.timeZone && event.start.includes('T')) {
      const years = zones.get(event.timeZone) ?? [];
      zones.set(event.timeZone, [...years, Number(event.start.slice(0, 4))]);
    }
  }
  const bytes = joinContentLines([
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${ICS_PRODUCT_ID}`,
    'METHOD:PUBLISH',
    ...[...zones].flatMap(([zone, years]) =>
      timeZoneBlock(zone, Math.min(...years), Math.max(...years)),
    ),
    ...spec.events.flatMap((event) => eventLines(event, stamp)),
    'END:VCALENDAR',
  ]);
  const lines = parseContentLines(bytes);
  const summaries = lines.filter((line) => line.name === 'SUMMARY').length;
  if (countBlocks(lines, 'VEVENT') !== spec.events.length || summaries !== spec.events.length) {
    throw NicheError.verify('icsEvents');
  }
  const used = new Set(
    spec.events.flatMap(({ start, timeZone }) =>
      start.includes('T') && timeZone !== undefined ? [timeZone] : [],
    ),
  );
  return used.size === 0
    ? { bytes }
    : { bytes, notes: [NicheNote.TIME_ZONE_USED], timeZones: [...used] };
}
