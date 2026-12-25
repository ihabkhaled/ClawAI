import type { officeEditSettings, SettingValuesOf } from '@claw/shared-convert';
import type { z } from 'zod';
import type { Element } from '@xmldom/xmldom';

import type { EditOpKind } from '../enums/office-edit.enum';
import type { editOpSchema } from '../utilities/plan.schema';

export type OfficeEditValues = SettingValuesOf<typeof officeEditSettings>;

export type EditOp = z.infer<typeof editOpSchema>;

export type OpOf<Kind extends EditOp['kind']> = Extract<EditOp, { kind: Kind }>;

export type ParagraphOp = OpOf<
  EditOpKind.SET_PARAGRAPH | EditOpKind.DELETE_PARAGRAPH | EditOpKind.INSERT_AFTER
>;

export type CellValue = string | number | boolean;

/** Part name to bytes, in the order the source package listed them. */
export type OfficePackage = Map<string, Buffer>;

export type PackageBounds = { maxEntries: number; maxInflatedBytes: number };

export type Relationship = { id: string; type: string; part: string };

export type SheetRef = { name: string; part: string };

/** A rectangle of cells; a whole column or row reaches to the edge of the sheet. */
export type SheetArea = { left: number; right: number; top: number; bottom: number };

/** Rows or columns that leave a sheet (`lines` sorted, `gone` the same), and which of the two they are. */
export type RemovedLines = {
  isRows: boolean;
  lines: readonly number[];
  gone: ReadonlySet<number>;
};

/** The new column and row of one corner of a reference; `isFixed` when a `$` stands before it. */
export type CornerMove = {
  column: (column: number, isFixed: boolean) => number;
  row: (row: number, isFixed: boolean) => number;
};

/** For each sheet (lower case) and column: the first and last row whose value may have changed. */
export type ChangedCells = Map<string, Map<number, { top: number; bottom: number }>>;

/**
 * One stored formula: where it is, what it reads (null: anything), and the cells it fills. `moved` is how
 * far a shared formula stands from the one it takes its text, and its list of reads, from.
 */
export type StoredFormula = {
  sheet: string;
  fills: SheetArea;
  reads: { sheet: string; area: SheetArea }[] | null;
  moved: { columns: number; rows: number };
};

export type FormulaReads = StoredFormula['reads'];

export type FoundFormula = StoredFormula & { cell: Element };

/** The cells of a sheet by row. */
export type SheetRows = Map<number, { column: number; cell: Element }[]>;

export type SlideRef = { id: string; relationshipId: string; part: string };

export type TextPiece = { node: Element | null; text: string; start: number };
