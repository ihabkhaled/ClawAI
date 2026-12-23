import { z } from 'zod';

import {
  PLAN_MAX_FREEZE,
  PLAN_MAX_ROW_CELLS,
  PLAN_MAX_ROWS,
  PLAN_MAX_TEXT,
  XLSX_MAX_CELL_CHARS,
  XLSX_MAX_ROWS,
} from '../constants/office-edit.constants';
import { EditOpKind } from '../enums/office-edit.enum';

/** Characters XML 1.0 cannot carry are refused here, before they can break a part. */
const xmlText = (max: number): z.ZodString =>
  z
    .string()
    .max(max)
    .refine((value) =>
      [...value].every((character) => {
        const code = character.codePointAt(0) ?? 0;
        const isControl = code < 32 && code !== 9 && code !== 10 && code !== 13;
        return !isControl && (code < 0xd800 || code > 0xdfff) && code !== 0xfffe && code !== 0xffff;
      }),
    );

const text = xmlText(PLAN_MAX_TEXT);
const needle = xmlText(PLAN_MAX_TEXT).min(1);
const position = z.number().int().positive();
const slide = position.optional();
const sheet = z.string().min(1).max(31).optional();
const value = z.union([xmlText(XLSX_MAX_CELL_CHARS), z.number(), z.boolean()]);
const frozen = z.number().int().min(0).max(PLAN_MAX_FREEZE);

export const editOpSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal(EditOpKind.REPLACE_TEXT),
    find: needle,
    replace: text,
    matchCase: z.boolean().optional(),
    wholeWord: z.boolean().optional(),
    slide,
  }),
  z.strictObject({ kind: z.literal(EditOpKind.SET_PARAGRAPH), anchor: needle, text, slide }),
  z.strictObject({ kind: z.literal(EditOpKind.DELETE_PARAGRAPH), anchor: needle, slide }),
  z.strictObject({ kind: z.literal(EditOpKind.INSERT_AFTER), anchor: needle, text, slide }),
  z.strictObject({
    kind: z.literal(EditOpKind.APPEND_TABLE_ROW),
    table: position,
    cells: z.array(text).min(1).max(PLAN_MAX_ROW_CELLS),
    slide,
  }),
  z.strictObject({
    kind: z.literal(EditOpKind.SET_CELL),
    sheet,
    cell: z.string().regex(/^[A-Z]{1,3}[1-9]\d{0,6}$/u),
    value: value.optional(),
    formula: xmlText(1000).min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal(EditOpKind.APPEND_ROWS),
    sheet,
    rows: z.array(z.array(value).min(1).max(PLAN_MAX_ROW_CELLS)).min(1).max(PLAN_MAX_ROWS),
  }),
  z.strictObject({
    kind: z.literal(EditOpKind.DELETE_ROWS),
    sheet,
    rows: z.array(position.max(XLSX_MAX_ROWS)).min(1).max(PLAN_MAX_ROWS),
  }),
  z.strictObject({
    kind: z.literal(EditOpKind.DELETE_COLUMNS),
    sheet,
    columns: z
      .array(z.string().regex(/^[A-Z]{1,3}$/u))
      .min(1)
      .max(PLAN_MAX_ROW_CELLS),
  }),
  z.strictObject({
    kind: z.literal(EditOpKind.FREEZE_PANES),
    sheet,
    rows: frozen,
    columns: frozen,
  }),
]);

export const editPlanSchema = z.strictObject({ operations: z.array(editOpSchema).min(1) });
