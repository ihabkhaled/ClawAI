/** One worksheet's cells by row and column. */
export type SheetRows = { name: string; rows: string[][] };

/** What one conversion may build from a source. */
export type TableLimits = { maxColumns: number; maxCells: number; maxChars: number };

/** Sheets read up to the limits; `cut` when something was left out. */
export type BoundedSheets = { sheets: SheetRows[]; cut: boolean };
