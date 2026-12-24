import type { TableLimits } from '../types/sheet-rows.types';

/**
 * Rows kept within the column, cell and character limits (ADR-315). One instance covers a whole
 * conversion, so the limits are shared by every sheet. A table costs rows times its widest row,
 * because the renderer pads every row to it.
 */
export class BoundedRows {
  /** True once anything was left out. */
  cut = false;
  /** True once nothing more can be taken. */
  full = false;
  private rows: string[][] = [];
  private widest = 0;
  private closedCells = 0;
  private chars = 0;

  constructor(private readonly limits: TableLimits) {}

  add(cells: readonly string[]): void {
    const kept = cells.slice(0, this.limits.maxColumns);
    const widest = Math.max(this.widest, kept.length);
    const total = this.closedCells + (this.rows.length + 1) * widest;
    const chars = kept.reduce((sum, cell) => sum + cell.length, this.chars);
    this.cut ||= kept.length < cells.length;
    if (total > this.limits.maxCells || chars > this.limits.maxChars) {
      this.cut = true;
      this.full = true;
      return;
    }
    // A row whose words all lay past the column limit is nothing but blanks now.
    if (kept.length < cells.length && kept.every((cell) => cell === '')) {
      return;
    }
    this.rows.push(kept);
    this.widest = widest;
    this.chars = chars;
  }

  /** The rows added since the last call: one table. */
  takeTable(): string[][] {
    const table = this.rows;
    this.closedCells += table.length * this.widest;
    this.rows = [];
    this.widest = 0;
    return table;
  }
}
