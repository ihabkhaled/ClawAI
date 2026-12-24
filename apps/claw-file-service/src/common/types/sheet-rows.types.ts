/** One worksheet's cells by row and column. */
export type SheetRows = { name: string; rows: string[][] };

/** What one conversion may build from a source. */
export type TableLimits = { maxColumns: number; maxCells: number; maxChars: number };

/** Sheets read up to the limits; `cut` when something was left out. */
export type BoundedSheets = { sheets: SheetRows[]; cut: boolean };

/** A worksheet of a workbook: the name on its tab and the part that holds its cells. */
export type WorksheetEntry = { name: string; entryName: string };

/** One filled cell, by its own address in the sheet. */
export type SheetCell = { ref: string; value: string; formula?: string };
export type SheetCells = { name: string; cells: SheetCell[] };

/** The filled cells of a workbook in tab order; `cut` when it holds more. */
export type WorkbookCells = { sheets: SheetCells[]; cut: boolean };
