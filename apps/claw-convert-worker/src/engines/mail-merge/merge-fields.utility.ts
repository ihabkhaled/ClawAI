import { FileErrorCode } from '@claw/shared-types';
import type { Document, Element } from '@xmldom/xmldom';

import { children, createLike, elements, setText } from '../office-edit/utilities/xml.utility';
import { MERGE_FIELD, RULE_FIELD } from './mail-merge.constants';
import { MailMergeReason } from './mail-merge.enum';
import { MailMergeError } from './mail-merge.error';
import type { OpenField } from './mail-merge.types';

function mergeFieldName(instruction: string): string | null {
  const match = MERGE_FIELD.exec(instruction);
  return match?.[1] ?? match?.[2] ?? null;
}

/** One plain run saying `{{name}}`, in the look of `like`. */
function placeholderRun(like: Element, name: string): Element {
  const run = createLike(like, 'r');
  const properties = children(like, 'rPr')[0];
  if (properties !== undefined) {
    run.appendChild(properties.cloneNode(true));
  }
  const text = createLike(like, 't');
  setText(text, `{{${name}}}`);
  run.appendChild(text);
  return run;
}

function simpleFields(document: Document): void {
  for (const field of elements(document, 'fldSimple')) {
    const instruction = field.getAttribute('w:instr');
    const name = mergeFieldName(instruction ?? '');
    const [run] = elements(field, 'r');
    if (name !== null && run !== undefined) {
      field.parentNode?.replaceChild(placeholderRun(run, name), field);
    }
  }
}

function fieldMark(run: Element): string | null {
  return children(run, 'fldChar')[0]?.getAttribute('w:fldCharType') ?? null;
}

/** A complex field is a row of runs: begin, instruction, separate, result, end. */
function complexFields(paragraph: Element): void {
  const runs = elements(paragraph, 'r');
  let open: number | null = null;
  for (const [index, run] of runs.entries()) {
    const mark = fieldMark(run);
    if (mark === 'begin') {
      open = index;
    }
    if (mark !== 'end' || open === null) {
      continue;
    }
    const field = runs.slice(open, index + 1);
    open = null;
    const instruction = field
      .flatMap((item) => elements(item, 'instrText'))
      .map((node) => node.textContent ?? '')
      .join('');
    const name = mergeFieldName(instruction);
    const [first] = field;
    if (name === null || first === undefined) {
      continue;
    }
    let styled = first;
    for (const item of field) {
      styled = elements(item, 't').length > 0 ? item : styled;
    }
    first.parentNode?.insertBefore(placeholderRun(styled, name), first);
    for (const item of field) {
      item.parentNode?.removeChild(item);
    }
  }
}

/** Text a rule reads stays as saved, so a field in it would leave every row the same wrong result. */
function assertNotInRule(instruction: string, around: readonly OpenField[]): void {
  const isMerge = mergeFieldName(instruction) !== null;
  const isRead = isMerge
    ? around.some((field) => !field.hasResult)
    : RULE_FIELD.test(instruction) || instruction.includes('{{');
  if (isRead) {
    throw new MailMergeError(FileErrorCode.UNSUPPORTED_SOURCE, MailMergeReason.FIELD_RULE);
  }
}

/**
 * Word saves the result of `{ IF { MERGEFIELD Sex } = "M" "Mr" "Ms" }`. We cannot work it out again, so
 * the template is refused. A field may start in one paragraph and end in another.
 */
function assertNoRules(document: Document): void {
  const open: OpenField[] = [];
  for (const node of elements(document, '*')) {
    const field = open.at(-1);
    if (node.localName === 'fldSimple') {
      assertNotInRule(node.getAttribute('w:instr') ?? '', open);
    } else if (node.localName === 'instrText' && field !== undefined) {
      field.instruction += node.textContent ?? '';
    } else if (node.localName === 'fldChar') {
      const mark = node.getAttribute('w:fldCharType');
      if (mark === 'begin') {
        open.push({ instruction: '', hasResult: false });
      } else if (field !== undefined && !field.hasResult) {
        assertNotInRule(field.instruction, open.slice(0, -1));
        field.hasResult = true;
      }
      if (mark === 'end') {
        open.pop();
      }
    }
  }
}

/** Turns Word MERGEFIELD codes into `{{name}}` text, so the filled file holds no live field. */
export function flattenMergeFields(document: Document): void {
  assertNoRules(document);
  simpleFields(document);
  for (const paragraph of elements(document, 'p')) {
    complexFields(paragraph);
  }
}
