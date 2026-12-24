import { z } from 'zod';

// invariant(provider-limit): Excel names its columns with 26 letters; the code before 'A'.
export const XLSX_COLUMN_LETTERS = 26;
export const XLSX_BEFORE_A = 64;

/** What file-service answers for a workbook: every filled cell by its own address, in tab order. */
export const workbookCellsSchema = z.object({
  sheets: z.array(
    z.object({
      name: z.string(),
      cells: z.array(
        z.object({
          ref: z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}$/u),
          value: z.string(),
          formula: z.string().optional(),
        }),
      ),
    }),
  ),
  /** It holds more than was sent. */
  cut: z.boolean(),
});
