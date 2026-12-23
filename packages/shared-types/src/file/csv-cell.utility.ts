import {
  HARMLESS_CSV_CELL,
  LEADING_HIDDEN_CHARACTERS,
  SPREADSHEET_FORMULA_START,
} from './csv-cell.constants';

/**
 * A CSV cell that a spreadsheet shows as text and never runs as a formula: `=HYPERLINK(...)` or
 * `+cmd|...` out of someone's file gets a leading quote. A number, a phone number or a dash stays as
 * it is. A hidden character or a full-width sign in front does not hide a formula. The one guard for
 * every CSV and TSV a service writes: the caller still does the delimiter quoting.
 */
export function csvSafeCell(value: string): string {
  const visible = value.replace(LEADING_HIDDEN_CHARACTERS, '');
  const probe = visible.charAt(0).normalize('NFKC') + visible.slice(1);
  return SPREADSHEET_FORMULA_START.test(probe) && !HARMLESS_CSV_CELL.test(probe)
    ? `'${value}`
    : value;
}
