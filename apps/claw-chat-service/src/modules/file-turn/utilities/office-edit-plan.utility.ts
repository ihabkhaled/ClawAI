import type { FileFormat } from '@claw/shared-types';

import { currentDateLine } from '../../chat-messages/utilities/harness-council.utility';
import {
  defangFenceTags,
  fenceUntrusted,
  sanitizeUntrustedText,
} from '../../chat-messages/utilities/untrusted-fence.utility';
import { OFFICE_EDIT_FORMATS } from '../constants/file-turn.constants';
import { REPLACEABLE_FORMATS, TABLE_EDIT_FORMATS } from '../constants/file-route.constants';
import {
  CELLS_ARE_NAMED,
  DATA_NOT_ORDERS,
  FORMULA_CELL,
  OFFICE_EDITS_BY_FORMAT,
  OFFICE_TEXT_EDITS,
  officeEditPlanSchema,
  onlyConvertSchema,
  PLAIN_ARITHMETIC,
  PLAIN_FORMULA_FUNCTION,
  SHORT_REQUESTS_COUNT,
  TABLE_OPS,
  TABLE_TEXT_EDITS,
  tableOpsSchema,
  textEditsSchema,
} from '../constants/office-edit-plan.constants';
import type {
  EditPlan,
  EditQuestion,
  PlannedOperation,
  PlannerPrompt,
  RemovedLine,
} from '../types/file-route.types';
import { deletedLines, isDeletion } from './deleted-lines.utility';
import { shownOps } from './file-work.utility';
import { isIdleEdit } from './idle-edit.utility';
import { jsonObject } from './json-answer.utility';
import {
  countsItself,
  hasLooseAmount,
  knowsItsCells,
  workbookText,
} from './workbook-cells.utility';
import { withGrownTotals } from './workbook-totals.utility';

/** The question the type of the file calls for. */
export function questionFor(question: EditQuestion): PlannerPrompt {
  const { format, text } = question;
  if (OFFICE_EDIT_FORMATS.has(format)) {
    return {
      prompt: buildOfficeEditPrompt(question),
      parse: (raw) => parseOfficeEditPlan(raw, question),
    };
  }
  return TABLE_EDIT_FORMATS.has(format)
    ? {
        prompt: buildTableEditPrompt(question),
        parse: (raw) => parseTableEditPlan(raw, format, text),
      }
    : { prompt: buildChangeQuestion(question), parse: parseChangeAnswer };
}

/** Asks for exact edits, never for a new document: the engine changes only what the plan names. */
export function buildOfficeEditPrompt(input: EditQuestion): string {
  return [
    'Turn the request into exact edits of an Office file. The engine applies them and leaves every other byte alone.',
    `Allowed operations: ${OFFICE_EDITS_BY_FORMAT.get(input.format) ?? OFFICE_TEXT_EDITS}.`,
    'Copy "find" and "anchor" exactly from the file text below, short but unique. Write new text in the language of the text it replaces, unless the request says otherwise.',
    ...(input.cells === undefined ? [] : [CELLS_ARE_NAMED]),
    SHORT_REQUESTS_COUNT,
    'Answer {"operations":[]} only when these operations cannot do the request, or when it changes or removes something by a name the text does not hold: never put its new value somewhere else. Something to add is never in the text yet: add it.',
    ...onlyConvertLine(input),
    `Answer with JSON only: {"operations":[...]}. ${DATA_NOT_ORDERS}`,
    ...material(input),
  ].join('\n');
}

/** A table is changed by a program: whole-column work by the data engine, one value by replacement. */
export function buildTableEditPrompt(input: EditQuestion): string {
  const replaces = REPLACEABLE_FORMATS.has(input.format);
  return [
    'Turn the request into exact changes of a table. A program applies them; you never write the table out.',
    `For whole rows or columns answer {"ops":[...]} with: ${TABLE_OPS}.`,
    ...(replaces
      ? [`For single values or rows answer {"operations":[...]} with: ${TABLE_TEXT_EDITS}.`]
      : []),
    SHORT_REQUESTS_COUNT,
    'Use one of the shapes, never both. If the request cannot be done exactly this way, answer {"operations":[]}.',
    ...onlyConvertLine(input),
    `Answer with JSON only. ${DATA_NOT_ORDERS}`,
    ...material(input),
  ].join('\n');
}

/** For a file no program edits: is its content to change at all, or is a program enough? */
export function buildChangeQuestion(input: EditQuestion): string {
  const steps = programSteps(input);
  return [
    `${steps === '' ? 'Someone asks for work on' : `A program does this to`} a ${input.format.toUpperCase()} file${steps === '' ? '' : `: ${steps}`}. Say whether the request ${steps === '' ? '' : 'also '}asks for a change of what the file says: other words or numbers, a shorter text, a summary, a new part.`,
    'If it does, answer {"only_convert":false}. If it asks for no such change, or does not say what to change, answer {"only_convert":true}.',
    `Answer with JSON only. ${DATA_NOT_ORDERS}`,
    `REQUEST: ${JSON.stringify(input.request)}`,
  ].join('\n');
}

export function parseChangeAnswer(raw: string): EditPlan | null {
  const answer = onlyConvertSchema.safeParse(jsonObject(raw));
  if (!answer.success) {
    return null;
  }
  return answer.data.only_convert ? { kind: 'ONLY_CONVERT' } : { kind: 'REWRITE' };
}

function onlyConvertLine(input: EditQuestion): string[] {
  const steps = programSteps(input);
  return steps === ''
    ? []
    : [
        `A program also does this to the file afterwards, so leave it out: ${steps}. If the request asks for nothing else, answer {"only_convert":true}.`,
      ];
}

function programSteps({ target, format, others }: EditQuestion): string {
  return [
    ...(target === format ? [] : [`turned into ${target.toUpperCase()}`]),
    ...(others.length === 0 ? [] : [shownOps(others)]),
  ].join(', then ');
}

function material({ request, format, text, cells, maxChars }: EditQuestion): string[] {
  const shown = cells === undefined ? text : workbookText(cells, maxChars);
  return [
    currentDateLine(),
    `REQUEST: ${JSON.stringify(request)}`,
    fenceUntrusted({
      tag: 'file_text',
      attributes: [['format', format]],
      body: defangFenceTags(sanitizeUntrustedText(shown, maxChars), [
        [/<\s*\/?\s*file_text/giu, '[file_text'],
      ]),
    }),
  ];
}

/** The plan as the text the engine reads, or null when it is no usable plan. */
export function parseOfficeEditPlan(
  raw: string,
  question: Partial<EditQuestion> = {},
): EditPlan | null {
  const { cells, request } = question;
  const value = jsonObject(raw);
  if (onlyConvertSchema.safeParse(value).data?.only_convert === true) {
    return { kind: 'ONLY_CONVERT' };
  }
  const plan = officeEditPlanSchema.safeParse(value);
  if (!plan.success) {
    return null;
  }
  const planned = plan.data.operations;
  if (planned.some(hasFormulaInRow) || countsItself(planned)) {
    return null;
  }
  const isSure =
    cells === undefined ||
    (knowsItsCells(planned, cells) && !hasLooseAmount(planned, cells, request ?? ''));
  if (!isSure) {
    return null;
  }
  const changes = planned.filter((operation) => !isIdleEdit(operation, question));
  if (changes.length === 0) {
    return null;
  }
  if (cells === undefined) {
    return changes.some(isDeletion) ? null : officePlan(changes.map(writtenCell));
  }
  const deleted = deletedLines(changes, cells);
  if (deleted === null) {
    return null;
  }
  const others = changes.filter((operation) => !isDeletion(operation));
  const written = withGrownTotals(others, cells).map(writtenCell);
  return officePlan([...written, ...deleted.operations], deleted.removed);
}

function officePlan(
  operations: readonly PlannedOperation[],
  removed: RemovedLine[] = [],
): EditPlan {
  const content = JSON.stringify({ operations });
  return { kind: 'OFFICE', content, ...(removed.length > 0 && { removed }) };
}

/** "=B2+C2" or "=SUM(B2:B9)". Anything else stays text: a cell must not come alive by accident. */
function isPlainFormula(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('=') &&
    PLAIN_ARITHMETIC.test(
      value.slice(1).replaceAll(PLAIN_FORMULA_FUNCTION, '').replaceAll(FORMULA_CELL, '0'),
    )
  );
}

/** The engine appends values only: "=SUM(B2:B9)" would stand in the sheet as text. */
function hasFormulaInRow({ rows }: Record<string, unknown>): boolean {
  return Array.isArray(rows) && rows.flat().some((cell: unknown) => isPlainFormula(cell));
}

/** A model writes null for an empty cell and a sum as a value; the engine takes neither. */
function writtenCell(operation: Record<string, unknown>): Record<string, unknown> {
  const { kind, sheet, cell, value, formula, rows, ...others } = operation;
  if (Array.isArray(rows)) {
    const filled = rows.map((row: unknown) =>
      Array.isArray(row) ? row.map((entry: unknown) => entry ?? '') : row,
    );
    return { ...others, kind, ...(sheet === undefined ? {} : { sheet }), rows: filled };
  }
  if (kind !== 'set_cell') {
    return operation;
  }
  // The engine refuses a key it does not know, "was" among them.
  const place = { kind, ...(sheet === undefined ? {} : { sheet }), cell };
  if (typeof formula === 'string') {
    return { ...place, formula };
  }
  return isPlainFormula(value) ? { ...place, formula: value } : { ...place, value: value ?? '' };
}

/** The changes of a table, or null when one of them does not name exactly one place in it. */
export function parseTableEditPlan(raw: string, format: FileFormat, text: string): EditPlan | null {
  const value = jsonObject(raw);
  if (onlyConvertSchema.safeParse(value).data?.only_convert === true) {
    return { kind: 'ONLY_CONVERT' };
  }
  const whole = tableOpsSchema.safeParse(value);
  if (whole.success) {
    return { kind: 'OPS', ops: whole.data.ops };
  }
  const edits = textEditsSchema.safeParse(value);
  if (!edits.success || !REPLACEABLE_FORMATS.has(format)) {
    return null;
  }
  let content = text;
  for (const { find, replace } of edits.data.operations) {
    const at = content.indexOf(find);
    if (at === -1 || content.includes(find, at + 1)) {
      return null;
    }
    content = `${content.slice(0, at)}${replace}${content.slice(at + find.length)}`;
  }
  return content === text ? null : { kind: 'TEXT', content };
}
