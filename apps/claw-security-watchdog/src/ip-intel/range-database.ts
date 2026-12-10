import { setImmediate } from 'node:timers/promises';

import { parseAddress, toLookupAddress } from './ip-address';
import { MAX_DATABASE_ROWS, MAX_ORGANISATION_LENGTH } from './ip-intel.constants';
import type { AddressLocation, ParsedAddress, RangeDatabase } from './ip-intel.types';

const COUNTRY_CODE = /^[A-Z]{2}$/;
const AS_NUMBER = /^\d{1,10}$/;

function unquote(field: string): string {
  const text = field.trim();
  return text.length > 1 && text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;
}

function toLocation(asnText: string, countryText: string, organisation: string): AddressLocation {
  const asn = AS_NUMBER.test(asnText) ? Number(asnText) : 0;
  // AS 0 is how iptoasn marks a range nobody announces ("Not routed").
  const routed = asn > 0;
  return {
    asn: routed ? asn : null,
    country: COUNTRY_CODE.test(countryText) ? countryText : null,
    organisation:
      routed && organisation !== '' ? organisation.slice(0, MAX_ORGANISATION_LENGTH) : null,
  };
}

/** A real row is under 200 characters; splitting a huge one made of commas takes gigabytes. */
const MAX_LINE_LENGTH = 1_024;
/** The event loop gets a turn after this many lines, so a large file never freezes the service. */
const LINES_PER_TURN = 2_000;

interface Parsing {
  database: RangeDatabase;
  locations: Map<string, AddressLocation>;
}

/** Adds one line to the database; false when it is not a usable row. */
function addRow({ database, locations }: Parsing, line: string): boolean {
  if (line.length > MAX_LINE_LENGTH) return false;
  const separator = line.includes('\t') ? '\t' : ',';
  const [first = '', second = '', asn = '', country = '', ...rest] = line.split(separator);
  const start = parseAddress(unquote(first));
  const end = parseAddress(unquote(second));
  if (start === null || start.family !== end?.family) return false;
  if (start.value > end.value) return false;
  const organisation = unquote(rest.join(separator));
  const key = `${unquote(asn)}|${unquote(country)}|${organisation}`;
  const location = locations.get(key) ?? toLocation(unquote(asn), unquote(country), organisation);
  locations.set(key, location);
  database[start.family].push({ start: start.value, end: end.value, location });
  return true;
}

/**
 * Reads `range_start, range_end, AS_number, country_code, AS_description` lines, tab or comma
 * separated (the description may itself contain commas). A few bad lines are skipped. It answers
 * `null` for a file that is not a database: no usable row, more bad rows than good ones, more rows
 * than the cap, or a last line without its newline (a cut-off download).
 */
export async function parseRangeDatabase(text: string): Promise<RangeDatabase | null> {
  if (!text.endsWith('\n')) return null;
  const parsing: Parsing = { database: { 4: [], 6: [] }, locations: new Map() };
  let lines = 0;
  let good = 0;
  let bad = 0;
  let from = 0;
  while (from < text.length) {
    const end = text.indexOf('\n', from);
    const line = text.slice(from, end);
    from = end + 1;
    lines += 1;
    if (lines > MAX_DATABASE_ROWS) return null;
    if (lines % LINES_PER_TURN === 0) await setImmediate();
    if (line === '' || line === '\r') continue;
    if (addRow(parsing, line)) good += 1;
    else bad += 1;
  }
  if (good === 0 || bad > good) return null;
  const { database } = parsing;
  for (const ranges of [database[4], database[6]]) sortByStart(ranges);
  return database;
}

/** Published files are already in order, and checking that is far cheaper than sorting them. */
function sortByStart(ranges: RangeDatabase[4]): void {
  const sorted = ranges.every((range, index) => {
    const previous = index === 0 ? undefined : ranges.at(index - 1);
    return previous === undefined || previous.start <= range.start;
  });
  if (!sorted) ranges.sort((a, b) => (a.start < b.start ? -1 : Number(a.start > b.start)));
}

/** Binary search for the last range starting at or before the address. Ranges do not overlap. */
export function findLocation(
  database: RangeDatabase,
  address: ParsedAddress,
): AddressLocation | null {
  const { family, value } = toLookupAddress(address);
  const ranges = family === 4 ? database[4] : database[6];
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const range = ranges.at(middle);
    if (range === undefined) break;
    if (value < range.start) high = middle - 1;
    else if (value > range.end) low = middle + 1;
    else {
      const { asn, country, organisation } = range.location;
      return asn === null && country === null && organisation === null ? null : range.location;
    }
  }
  return null;
}
