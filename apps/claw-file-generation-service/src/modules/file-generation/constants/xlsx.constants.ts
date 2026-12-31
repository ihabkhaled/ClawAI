/** SpreadsheetML namespaces and fixed parts (F3b, ADR-108). */
// invariant(provider-limit): Excel names its columns with 26 letters.
export const XLSX_COLUMN_LETTERS = 26;
/**
 * The only formulas a workbook is given: one sum function over one range of its own sheet. No other
 * sheet, file, address or second function, so nothing a model wrote can reach outside the cells.
 */
export const XLSX_PLAIN_FORMULA =
  /^=(?<name>SUM|AVERAGE|MIN|MAX|COUNT)\((?<from>[A-Z]{1,2}[1-9]\d{0,5}):(?<to>[A-Z]{1,2}[1-9]\d{0,5})\)$/u;
// invariant(security): formulas are worked out on the request thread; a range read per cell is quadratic in model text.
export const XLSX_FORMULA_READ_BUDGET_CELLS = 500_000;
const total = (values: number[]): number => values.reduce((sum, value) => sum + value, 0);
/** What each function of `XLSX_PLAIN_FORMULA` gives for the numbers in its range. */
export const XLSX_FORMULA_RESULTS: ReadonlyMap<string, (values: number[]) => number> = new Map([
  ['SUM', total],
  ['AVERAGE', (values: number[]) => total(values) / (values.length || 1)],
  ['MIN', (values: number[]) => values.reduce((a, b) => Math.min(a, b), values[0] ?? 0)],
  ['MAX', (values: number[]) => values.reduce((a, b) => Math.max(a, b), values[0] ?? 0)],
  ['COUNT', (values: number[]) => values.length],
]);
export const XLSX_MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const XLSX_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const XLSX_PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const XLSX_XML_HEADER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${String.fromCharCode(10)}`;

/** From the top of the row, so every cell starts on the line where a cell with more lines does. */
const cellStyles = (isWrapped: boolean): string =>
  [0, 1]
    .map(
      (font) =>
        `<xf numFmtId="0" fontId="${String(font)}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"${isWrapped ? ' wrapText="1"' : ''}/></xf>`,
    )
    .join('');

/** Cell styles: 0 normal, 1 bold (the header row), 2 normal and 3 bold with their lines wrapped. */
export const XLSX_STYLES = `${XLSX_XML_HEADER}<styleSheet xmlns="${XLSX_MAIN_NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">${cellStyles(false)}${cellStyles(true)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
