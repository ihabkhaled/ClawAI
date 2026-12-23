import { assertHolds, assertIntact, assertType } from '../utilities/facts.utility';
import { decodeText } from '../utilities/text.utility';
import type { StructureVerifier } from '../verify.types';

type Line = { name: string; value: string };
type Block = { name: string; lines: Line[] };

/** Continuation lines joined (RFC 5545 and 6350), each split into its name and its value. */
function contentLines(text: string): Line[] {
  return text
    .replaceAll(/\r?\n[ \t]/gu, '')
    .split(/\r?\n/u)
    .filter((line) => line.length > 0)
    .map((line) => {
      // A quoted parameter may hold a colon of its own.
      // eslint-disable-next-line security/detect-unsafe-regex -- each parameter starts with its own `;`
      const split = /^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^":;]*))*):(.*)$/u.exec(line);
      assertIntact(split !== null);
      return { name: split[1]?.toUpperCase() ?? '', value: split[3] ?? '' };
    });
}

/** The BEGIN/END blocks, in the order they close. Every line belongs to one. */
function blocksOf(lines: readonly Line[]): Block[] {
  const open: Block[] = [];
  const closed: Block[] = [];
  for (const line of lines) {
    if (line.name === 'BEGIN') {
      open.push({ name: line.value.toUpperCase(), lines: [] });
      continue;
    }
    const current = open.at(-1);
    assertIntact(current !== undefined);
    if (line.name === 'END') {
      assertIntact(current.name === line.value.toUpperCase());
      closed.push(current);
      open.pop();
    } else {
      current.lines.push(line);
    }
  }
  assertIntact(open.length === 0);
  return closed;
}

const hasAll = (block: Block, names: readonly string[]): boolean =>
  names.every((name) => block.lines.some((line) => line.name === name && line.value !== ''));

const ENTRIES: ReadonlySet<string> = new Set(['VEVENT', 'VTODO', 'VJOURNAL']);

/** A calendar with at least one entry; every event has what a calendar needs to import it. */
export const verifyIcs: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  assertType(/^BEGIN:VCALENDAR\r?\n/iu.test(text));
  const blocks = blocksOf(contentLines(text));
  const calendars = blocks.filter(({ name }) => name === 'VCALENDAR');
  assertIntact(calendars.every((block) => hasAll(block, ['VERSION', 'PRODID'])));
  const entries = blocks.filter(({ name }) => ENTRIES.has(name));
  assertHolds(entries.length > 0);
  assertIntact(entries.every((block) => hasAll(block, ['UID', 'DTSTAMP'])));
  const events = entries.filter(({ name }) => name === 'VEVENT');
  assertIntact(events.every((block) => hasAll(block, ['DTSTART'])));
  return { text, hasVisual: false };
};

/** One or more contacts, each with a version and a name to show. */
export const verifyVcf: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  assertType(/^BEGIN:VCARD\r?\n/iu.test(text));
  const cards = blocksOf(contentLines(text));
  assertIntact(cards.every((card) => card.name === 'VCARD' && hasAll(card, ['VERSION', 'FN'])));
  return { text, hasVisual: false };
};

const TIME = String.raw`(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[.,](\d{3})`;
// eslint-disable-next-line security/detect-non-literal-regexp -- built from the literal above
const TIMING = new RegExp(String.raw`^${TIME}[ \t]+-->[ \t]+${TIME}(?:[ \t].*)?$`, 'u');

function seconds([hours, minutes, whole, thousandths]: readonly (string | undefined)[]): number {
  const total = Number(hours ?? 0) * 3600 + Number(minutes) * 60 + Number(whole);
  return total + Number(thousandths) / 1000;
}

/** The words of every cue. A line that points `-->` but is no valid time range is damage. */
function cueText(text: string, separator: ',' | '.'): string {
  const words: string[] = [];
  // eslint-disable-next-line security/detect-unsafe-regex -- a line break is one sign or two, never both
  for (const block of text.split(/(?:\r?\n){2,}/u)) {
    const lines = block.split(/\r?\n/u);
    const at = lines.findIndex((line) => line.includes('-->'));
    const timing = lines.at(Math.max(at, 0)) ?? '';
    if (at === -1) {
      continue;
    }
    const parts = TIMING.exec(timing);
    assertIntact(parts !== null && timing.includes(separator));
    assertIntact(seconds(parts.slice(5, 9)) > seconds(parts.slice(1, 5)));
    words.push(...lines.slice(at + 1));
  }
  return words.join('\n');
}

export const verifySrt: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  assertType(/^\s*\d+\r?\n\d/u.test(text));
  return { text: cueText(text, ','), hasVisual: false };
};

export const verifyVtt: StructureVerifier = async (bytes) => {
  const text = decodeText(bytes);
  assertType(/^WEBVTT(?:[ \t\r\n]|$)/u.test(text));
  return { text: cueText(text, '.'), hasVisual: false };
};
