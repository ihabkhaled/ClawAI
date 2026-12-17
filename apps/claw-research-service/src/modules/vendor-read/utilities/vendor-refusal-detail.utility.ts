const MARK = 'HTTP ';
const STATUS_DIGITS = 3;
const KIND_SHAPE = /^[A-Za-z0-9_-]{2,60}$/u;

/** The status and kind of refusal inside a fixed vendor-error sentence (`... HTTP 400 (kind)`), or null when it names none. */
export function refusalOf(detail: string | undefined): { status: number; text: string } | null {
  const at = detail?.indexOf(MARK) ?? -1;
  if (detail === undefined || at === -1) {
    return null;
  }
  const digits = detail.slice(at + MARK.length, at + MARK.length + STATUS_DIGITS);
  if (!/^\d{3}$/u.test(digits)) {
    return null;
  }
  const rest = detail.slice(at + MARK.length + STATUS_DIGITS);
  const close = rest.indexOf(')');
  const kind = rest.startsWith(' (') && close > 2 ? rest.slice(2, close) : null;
  return {
    status: Number.parseInt(digits, 10),
    text: kind !== null && KIND_SHAPE.test(kind) ? `HTTP ${digits}, ${kind}` : `HTTP ${digits}`,
  };
}
