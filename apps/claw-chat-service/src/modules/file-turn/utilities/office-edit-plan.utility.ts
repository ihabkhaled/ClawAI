import type { FileFormat } from '@claw/shared-types';

import {
  defangFenceTags,
  fenceUntrusted,
  sanitizeUntrustedText,
} from '../../chat-messages/utilities/untrusted-fence.utility';
import { OFFICE_EDIT_FORMATS } from '../constants/file-turn.constants';
import { REPLACEABLE_FORMATS, TABLE_EDIT_FORMATS } from '../constants/file-route.constants';
import {
  DATA_NOT_ORDERS,
  OFFICE_EDITS_BY_FORMAT,
  OFFICE_TEXT_EDITS,
  officeEditPlanSchema,
  onlyConvertSchema,
  SHORT_REQUESTS_COUNT,
  TABLE_OPS,
  TABLE_TEXT_EDITS,
  tableOpsSchema,
  textEditsSchema,
} from '../constants/office-edit-plan.constants';
import type { EditPlan, EditQuestion, PlannerPrompt } from '../types/file-route.types';
import { shownOps } from './file-work.utility';

/** The question the type of the file calls for. */
export function questionFor(question: EditQuestion): PlannerPrompt {
  const { format, text } = question;
  if (OFFICE_EDIT_FORMATS.has(format)) {
    return { prompt: buildOfficeEditPrompt(question), parse: parseOfficeEditPlan };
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
    SHORT_REQUESTS_COUNT,
    'If the request cannot be done with these operations, or the place it means is not in the text, answer {"operations":[]}.',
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

function material({ request, format, text, maxChars }: EditQuestion): string[] {
  return [
    `REQUEST: ${JSON.stringify(request)}`,
    fenceUntrusted({
      tag: 'file_text',
      attributes: [['format', format]],
      body: defangFenceTags(sanitizeUntrustedText(text, maxChars), [
        [/<\s*\/?\s*file_text/giu, '[file_text'],
      ]),
    }),
  ];
}

/** The plan as the text the engine reads, or null when it is no usable plan. */
export function parseOfficeEditPlan(raw: string): EditPlan | null {
  const value = jsonObject(raw);
  if (onlyConvertSchema.safeParse(value).data?.only_convert === true) {
    return { kind: 'ONLY_CONVERT' };
  }
  const plan = officeEditPlanSchema.safeParse(value);
  return plan.success ? { kind: 'OFFICE', content: JSON.stringify(plan.data) } : null;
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

function jsonObject(raw: string): unknown {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}
