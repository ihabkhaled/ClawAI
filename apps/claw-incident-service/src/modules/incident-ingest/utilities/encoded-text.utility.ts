import {
  BASE64_OFFSETS,
  BASE64_RUN,
  ENCODED_MARK,
  ENCODED_MAX_RUN,
  ENCODED_MIN_DECODED_BYTES,
  HEX_OFFSETS,
  HEX_PREFIX,
  HEX_RUN,
  PERCENT_RUN,
  UNREADABLE_CHARACTER,
} from '../constants/incident-sanitizer.constants';

/**
 * True when the bytes are text a person could read. Random bytes almost never are, so an ordinary identifier or a
 * hash does not match. NULs are dropped first: UTF-16 text has one after every Latin letter.
 */
function isReadable(bytes: Buffer): boolean {
  const meaningful = bytes.filter((byte) => byte !== 0);
  if (meaningful.length < ENCODED_MIN_DECODED_BYTES) return false;
  try {
    // `stream` tolerates a character cut off at the end of the run.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(meaningful, { stream: true });
    return !UNREADABLE_CHARACTER.test(text);
  } catch {
    return false;
  }
}

function hidesText(run: string): boolean {
  if (run.length >= ENCODED_MAX_RUN) return true;
  if (HEX_RUN.test(run)) {
    const digits = run.replace(HEX_PREFIX, '');
    return HEX_OFFSETS.some((offset) => isReadable(Buffer.from(digits.slice(offset), 'hex')));
  }
  return BASE64_OFFSETS.some((offset) => isReadable(Buffer.from(run.slice(offset), 'base64')));
}

function hidesPercentText(run: string): boolean {
  return isReadable(Buffer.from(run.replaceAll('%', ''), 'hex'));
}

/** Replaces base64, hex and percent-encoded runs that decode to text: what the plain patterns cannot see into. */
export function removeEncodedText(text: string): string {
  return text
    .replace(PERCENT_RUN, (run) => (hidesPercentText(run) ? ENCODED_MARK : run))
    .replace(BASE64_RUN, (run) => (hidesText(run) ? ENCODED_MARK : run));
}
