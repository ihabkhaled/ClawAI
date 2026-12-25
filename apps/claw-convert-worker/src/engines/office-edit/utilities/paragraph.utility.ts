/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { FileErrorCode } from '@claw/shared-types';
import type { Document, Element, Node } from '@xmldom/xmldom';

import { ROW_OWN_ELEMENTS, TRACKED_MARKS } from '../constants/office-edit.constants';
import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OpOf, ParagraphOp } from '../types/office-edit.types';
import { followDirection } from './direction.utility';
import { layLines } from './lines.utility';
import { paragraphText, plainText } from './text.utility';
import { children, createLike, dropIds, elements, setText } from './xml.utility';

function unsupported(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
}

function ancestor(node: Element, localName: string): Element | null {
  let current = node.parentNode as Element | null;
  while (current?.nodeType === 1 && current.localName !== localName) {
    current = current.parentNode as Element | null;
  }
  return current?.nodeType === 1 ? current : null;
}

/**
 * The one paragraph `anchor` means: the one that is it, else the one that starts with it, else the one
 * that holds it. None or several is an error, never a guess. Office keeps a second copy of a text box for
 * older programs, so the same paragraph there comes along.
 */
function findParagraph(documents: readonly Document[], anchor: string): Element[] {
  const names = new Set(['p']);
  const wanted = plainText(anchor).trim();
  const holding = documents
    .flatMap((document) => elements(document, 'p'))
    .map((node) => ({ node, text: plainText(paragraphText(node, names)).trim() }))
    .filter(({ text }) => wanted !== '' && text.includes(wanted));
  const shown = holding.filter(({ node }) => ancestor(node, 'Fallback') === null);
  const exact = shown.filter(({ text }) => text === wanted);
  const starting = shown.filter(({ text }) => text.startsWith(wanted));
  const found = [exact, starting, shown].find((list) => list.length > 0) ?? [];
  const [first] = found;
  if (first === undefined || found.length > 1) {
    const reason = first === undefined ? EditReason.TARGET_NOT_FOUND : EditReason.TARGET_AMBIGUOUS;
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, reason, { matches: found.length });
  }
  const pair = ancestor(first.node, 'AlternateContent');
  const copies = holding.filter(
    ({ node, text }) =>
      pair !== null &&
      text === first.text &&
      ancestor(node, 'Fallback') !== null &&
      ancestor(node, 'AlternateContent') === pair,
  );
  return [first, ...copies].map(({ node }) => node);
}

/** Whether `node` belongs to `paragraph` itself and not to a text box anchored inside it. */
function isOwn(paragraph: Element, node: Element): boolean {
  let current = node.parentNode as Element | null;
  while (current?.nodeType === 1 && current.localName !== 'p') {
    current = current.parentNode as Element | null;
  }
  return current === paragraph;
}

function ownRuns(paragraph: Element): Element[] {
  return elements(paragraph, 'r').filter((run) => isOwn(paragraph, run));
}

function showsText(run: Element): boolean {
  return children(run, 't').length > 0;
}

/** The look an empty paragraph was given: that of its end mark, which is what typing into it would use. */
function markLook(paragraph: Element): Element | undefined {
  const [mark] = [
    ...children(paragraph, 'endParaRPr'),
    ...children(paragraph, 'pPr').flatMap((properties) => children(properties, 'rPr')),
  ];
  if (mark === undefined) {
    return undefined;
  }
  const look = createLike(paragraph, 'rPr');
  for (const { name, value } of Array.from(mark.attributes)) {
    look.setAttribute(name, value);
  }
  for (const node of Array.from(mark.childNodes)) {
    // Who inserted or deleted the mark itself is no look.
    if (!TRACKED_MARKS.has((node as Element).localName ?? '')) {
      look.appendChild(node.cloneNode(true));
    }
  }
  return look;
}

/** A run with the new text, in the look of the paragraph's first text. */
function runWith(paragraph: Element, value: string): Element {
  const runs = ownRuns(paragraph);
  const like = runs.find(showsText) ?? runs[0];
  const run = (like?.cloneNode(false) as Element | undefined) ?? createLike(paragraph, 'r');
  const properties =
    like === undefined ? markLook(paragraph) : children(like, 'rPr')[0]?.cloneNode(true);
  if (properties !== undefined) {
    run.appendChild(properties);
  }
  const text = createLike(run, 't');
  setText(text, value);
  run.appendChild(text);
  return run;
}

/** Takes the text out of a run. What else it holds (a picture, a text box, a field) stays. */
function clearText(run: Element): void {
  for (const node of ['t', 'tab', 'cr', 'br'].flatMap((name) => children(run, name))) {
    const kind = Array.from(node.attributes).find((item) => item.localName === 'type')?.value;
    // A page or column break is layout, not text.
    if (kind !== 'page' && kind !== 'column') {
      run.removeChild(node);
    }
  }
  const left = Array.from(run.childNodes).filter((node) => (node as Element).localName !== 'rPr');
  if (left.length === 0) {
    run.parentNode?.removeChild(run);
  }
}

/** Gives the paragraph new text where its old text began; its own properties stay. */
function setParagraphText(paragraph: Element, value: string): void {
  const run = runWith(paragraph, value);
  const texts = ownRuns(paragraph).filter(showsText);
  // Beside a link or a tracked change, never inside it.
  let place: Node | null | undefined = texts[0];
  while (place && place.parentNode !== paragraph) {
    place = place.parentNode;
  }
  // In a slide paragraph the end properties must stay last.
  paragraph.insertBefore(run, place ?? children(paragraph, 'endParaRPr')[0] ?? null);
  for (const text of children(run, 't')) {
    layLines(text);
  }
  for (const old of texts) {
    clearText(old);
  }
}

/** A new paragraph with the properties and look of `like`, and none of its other content. */
function paragraphLike(like: Element, value: string): Element {
  const copy = like.cloneNode(false) as Element;
  dropIds(copy);
  const [before, after] = ['pPr', 'endParaRPr'].map((name) =>
    children(like, name).map((node) => node.cloneNode(true)),
  );
  for (const node of [...(before ?? []), runWith(like, value), ...(after ?? [])]) {
    copy.appendChild(node);
  }
  for (const text of children(copy, 'r').flatMap((run) => children(run, 't'))) {
    layLines(text);
  }
  return copy;
}

function changeParagraph(paragraph: Element, op: ParagraphOp): void {
  const before = paragraphText(paragraph, new Set(['p']));
  if (op.kind === EditOpKind.SET_PARAGRAPH) {
    setParagraphText(paragraph, op.text);
    followDirection(paragraph, ownRuns(paragraph).filter(showsText), before, op.text);
    return;
  }
  const parent = paragraph.parentNode as Element;
  // A section break lives inside the paragraph that ends the section.
  if (elements(paragraph, 'sectPr').length > 0) {
    throw unsupported();
  }
  if (op.kind === EditOpKind.DELETE_PARAGRAPH) {
    // A cell or text box must keep one paragraph.
    if (children(parent, 'p').length === 1) {
      throw unsupported();
    }
    parent.removeChild(paragraph);
    return;
  }
  const added = paragraphLike(paragraph, op.text);
  followDirection(added, ownRuns(added), before, op.text);
  parent.insertBefore(added, paragraph.nextSibling);
}

export function applyParagraphOp(documents: readonly Document[], op: ParagraphOp): void {
  for (const paragraph of findParagraph(documents, op.anchor)) {
    changeParagraph(paragraph, op);
  }
}

/** Adds a row shaped like the last one, so borders, shading and fonts carry on. */
export function appendTableRow(
  documents: readonly Document[],
  op: OpOf<EditOpKind.APPEND_TABLE_ROW>,
): void {
  const table = documents.flatMap((document) => elements(document, 'tbl'))[op.table - 1];
  const last = table === undefined ? undefined : children(table, 'tr').at(-1);
  if (table === undefined || last === undefined) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.TARGET_NOT_FOUND);
  }
  const row = last.cloneNode(true) as Element;
  dropIds(row);
  // Pictures, bookmarks and being a heading are the last row's own, not its shape. On a slide its id
  // is in the extension list.
  const own = ROW_OWN_ELEMENTS.flatMap((name) => elements(row, name));
  for (const node of [...own, ...children(row, 'extLst')]) {
    node.parentNode?.removeChild(node);
  }
  const cells = children(row, 'tc');
  const isMerged = ['vMerge', 'hMerge', 'gridSpan', 'rowSpan'].some(
    (name) =>
      elements(row, name).length > 0 || cells.some((cell) => Boolean(cell.getAttribute(name))),
  );
  if (isMerged || cells.length !== op.cells.length) {
    throw unsupported();
  }
  for (const [index, cell] of cells.entries()) {
    const [paragraph, ...rest] = elements(cell, 'p');
    if (paragraph === undefined) {
      throw unsupported();
    }
    for (const extra of rest) {
      extra.parentNode?.removeChild(extra);
    }
    setParagraphText(paragraph, op.cells.at(index) ?? '');
  }
  table.appendChild(row);
}
