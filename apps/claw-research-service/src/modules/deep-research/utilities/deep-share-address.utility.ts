import { REDACTION_REPLACEMENT } from '../../../common/constants/content-safety.constants';
import {
  DEEP_SHARE_CITATION,
  DEEP_SHARE_PRIVATE_PARAM,
  DEEP_SHARE_REPORT_ADDRESS,
  DEEP_SHARE_TRAILING_PUNCTUATION,
} from '../constants/deep-share.constants';
import type { DeepShareSourceRow } from '../types/deep-share.types';

const WEB_ADDRESS = /^https?:\/\//iu;
/** Where markdown glues one link to the next with no space between. */
const LINK_JOINT = '](';

/** The address without a user name, a password or a query value that may be a credential. */
export function publicUrlOf(url: string): string | null {
  if (!WEB_ADDRESS.test(url) || !URL.canParse(url)) {
    return null;
  }
  const parsed = new URL(url);
  parsed.username = '';
  parsed.password = '';
  const params = [...parsed.searchParams];
  const kept = params.filter(([name]) => !DEEP_SHARE_PRIVATE_PARAM.test(name));
  // Filtered in one pass: deleting name by name is quadratic on a hostile address.
  if (kept.length !== params.length) {
    parsed.search = new URLSearchParams(kept).toString();
  }
  if (DEEP_SHARE_PRIVATE_PARAM.test(parsed.hash)) {
    parsed.hash = '';
  }
  return parsed.toString();
}

/** The address, and what only surrounds it: closing punctuation and brackets the address never opened. */
function splitTail(written: string): [string, string] {
  const count = (mark: string): number => written.split(mark).length - 1;
  let spareRound = count(')') - count('(');
  let spareSquare = count(']') - count('[');
  let end = written.length;
  while (end > 0) {
    const last = written.charAt(end - 1);
    if (last === ')' && spareRound > 0) {
      spareRound -= 1;
    } else if (last === ']' && spareSquare > 0) {
      spareSquare -= 1;
    } else if (!DEEP_SHARE_TRAILING_PUNCTUATION.includes(last)) {
      break;
    }
    end -= 1;
  }
  return [written.slice(0, end), written.slice(end)];
}

/** One address inside the report: kept as written unless something private has to come out of it. */
function cleanAddress(piece: string): string {
  if (!WEB_ADDRESS.test(piece)) {
    return piece;
  }
  const [written, tail] = splitTail(piece);
  const cleaned = publicUrlOf(written);
  if (cleaned === null) {
    return `${REDACTION_REPLACEMENT}${tail}`;
  }
  return cleaned === new URL(written).toString() ? piece : `${cleaned}${tail}`;
}

/** The report prints addresses too. Everything up to a space is examined, so a bracket hides nothing. */
export function cleanReportAddresses(markdown: string): string {
  return markdown.replaceAll(DEEP_SHARE_REPORT_ADDRESS, (run) =>
    run.split(LINK_JOINT).map(cleanAddress).join(LINK_JOINT),
  );
}

/** One form for comparing: the report's source lines write brackets percent-encoded. */
function comparable(url: string): string | null {
  return (
    publicUrlOf(url)?.replaceAll(
      /[()[\]]/gu,
      (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`,
    ) ?? null
  );
}

/** The sources an edited report still cites, by number or by address. */
export function citedSources(
  rows: readonly DeepShareSourceRow[],
  markdown: string,
): DeepShareSourceRow[] {
  const numbers = new Set(
    [...markdown.matchAll(DEEP_SHARE_CITATION)].flatMap((match) =>
      (match[1] ?? '').split(',').map(Number),
    ),
  );
  const addresses = new Set(
    [...markdown.matchAll(DEEP_SHARE_REPORT_ADDRESS)]
      .flatMap((match) => match[0].split(LINK_JOINT))
      .map((piece) => comparable(splitTail(piece)[0])),
  );
  return rows.filter((row) => {
    const address = comparable(row.url);
    return (
      (row.citationIndex !== null && numbers.has(row.citationIndex)) ||
      (address !== null && addresses.has(address))
    );
  });
}
