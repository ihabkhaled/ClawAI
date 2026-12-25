import { FileErrorCode, type FileOp, FileOpType } from '@claw/shared-types';
import type { Element } from '@xmldom/xmldom';

import {
  OFFICE_RELATIONSHIP_NAMESPACE,
  PRESENTATION_PART,
  ROOT_RELS_PART,
} from '../constants/office-edit.constants';
import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage, SlideRef } from '../types/office-edit.types';
import {
  dropUnreachableParts,
  relationshipsOf,
  relationshipsPartOf,
} from './relationships.utility';
import { elements, readPart, writePart } from './xml.utility';

function badTarget(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.TARGET_NOT_FOUND);
}

function relationshipId(node: Element): string {
  return node.getAttributeNS(OFFICE_RELATIONSHIP_NAMESPACE, 'id') ?? '';
}

/** Slides in the order the deck shows them (`sldIdLst`), not by part number. */
export function slidesOf(pack: OfficePackage): SlideRef[] {
  const targets = relationshipsOf(pack, PRESENTATION_PART);
  return elements(readPart(pack, PRESENTATION_PART), 'sldId')
    .filter((node) => relationshipId(node) !== '')
    .map((node) => {
      const id = relationshipId(node);
      const part = targets.find((target) => target.id === id)?.part;
      if (part === undefined || !pack.has(part)) {
        throw new OfficeEditError(FileErrorCode.SOURCE_CORRUPT, EditReason.UNREADABLE);
      }
      return { id: node.getAttribute('id') ?? '', relationshipId: id, part };
    });
}

/** The slide XML and speaker notes of one slide, or of the whole deck. */
export function slideTextParts(pack: OfficePackage, slide: number | undefined): string[] {
  const slides = slidesOf(pack);
  const chosen = slide === undefined ? slides : slides.slice(slide - 1, slide);
  if (chosen.length === 0) {
    throw badTarget();
  }
  return chosen.flatMap(({ part }) => [
    part,
    ...relationshipsOf(pack, part)
      .filter((target) => target.type.endsWith('/notesSlide'))
      .map((target) => target.part),
  ]);
}

/** The new list of 1-based slide positions a PAGES or REORDER op asks for. */
function wantedOrder(op: FileOp, count: number): number[] {
  const all = Array.from({ length: count }, (_, index) => index + 1);
  if (op.type === FileOpType.REORDER) {
    const distinct = new Set(op.order);
    const isWhole =
      distinct.size === count && op.order.length === count && all.every((n) => distinct.has(n));
    if (!isWhole) {
      throw badTarget();
    }
    return op.order;
  }
  if (op.type !== FileOpType.PAGES || !Array.isArray(op.ranges)) {
    throw badTarget();
  }
  const listed = new Set<number>();
  for (const range of op.ranges) {
    const { from, to } = range;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > count) {
      throw badTarget();
    }
    for (let index = from; index <= to; index += 1) {
      listed.add(index);
    }
  }
  const kept = all.filter((n) => listed.has(n) !== (op.drop === true));
  if (listed.size === 0 || kept.length === 0) {
    throw badTarget();
  }
  return kept;
}

/** A link from a kept slide to a removed one would leave the deck broken. */
function assertNoLinksInto(pack: OfficePackage, kept: SlideRef[], removed: SlideRef[]): void {
  const gone = new Set(removed.map((slide) => slide.part));
  const isLinked = kept.some((slide) =>
    relationshipsOf(pack, slide.part).some(
      (target) => target.type.endsWith('/relationships/slide') && gone.has(target.part),
    ),
  );
  if (isLinked) {
    throw new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
  }
}

function removeNodes(nodes: Element[], isGone: (node: Element) => boolean): void {
  for (const node of nodes.filter(isGone)) {
    node.parentNode?.removeChild(node);
  }
}

/** Rewrites the slide list in the new order and forgets the removed slides everywhere in it. */
function rewritePresentation(pack: OfficePackage, kept: SlideRef[], removed: SlideRef[]): void {
  const document = readPart(pack, PRESENTATION_PART);
  const listed = elements(document, 'sldId').filter((node) => relationshipId(node) !== '');
  const list = listed[0]?.parentNode;
  if (!list) {
    throw badTarget();
  }
  for (const node of listed) {
    list.removeChild(node);
  }
  for (const slide of kept) {
    const node = listed.find((candidate) => relationshipId(candidate) === slide.relationshipId);
    if (node !== undefined) {
      list.appendChild(node);
    }
  }
  const goneIds = new Set(removed.map((slide) => slide.id));
  const goneRelationships = new Set(removed.map((slide) => slide.relationshipId));
  // Sections list slide ids; custom shows list relationship ids.
  removeNodes(
    elements(document, 'sldId'),
    (node) => relationshipId(node) === '' && goneIds.has(node.getAttribute('id') ?? ''),
  );
  removeNodes(elements(document, 'sld'), (node) => goneRelationships.has(relationshipId(node)));
  // A section named after the slides it held is as telling as their titles.
  removeNodes(
    elements(document, 'section'),
    (node) => removed.length > 0 && elements(node, 'sldId').length === 0,
  );
  writePart(pack, PRESENTATION_PART, document);
}

/** Cuts a part's own links to the removed slides: the saved outline view lists slides too. */
function unlink(pack: OfficePackage, part: string, removed: readonly SlideRef[]): void {
  const gone = new Set(removed.map((slide) => slide.part));
  const ids = new Set(
    relationshipsOf(pack, part)
      .filter((target) => gone.has(target.part))
      .map((target) => target.id),
  );
  if (ids.size === 0) {
    return;
  }
  const relationsPart = relationshipsPartOf(part);
  const relations = readPart(pack, relationsPart);
  removeNodes(elements(relations, 'Relationship'), (node) =>
    ids.has(node.getAttribute('Id') ?? ''),
  );
  writePart(pack, relationsPart, relations);
  if (part !== PRESENTATION_PART) {
    const document = readPart(pack, part);
    removeNodes(elements(document, 'sld'), (node) => ids.has(relationshipId(node)));
    writePart(pack, part, document);
  }
}

/** Every line of text on these slides and in their notes, trimmed. */
function linesOf(pack: OfficePackage, slides: readonly SlideRef[]): Set<string> {
  const parts = slides.flatMap(({ part }) => [
    part,
    ...relationshipsOf(pack, part)
      .filter((target) => target.type.endsWith('/notesSlide') && pack.has(target.part))
      .map((target) => target.part),
  ]);
  const paragraphs = parts.flatMap((part) => elements(readPart(pack, part), 'p'));
  return new Set(paragraphs.map((paragraph) => (paragraph.textContent ?? '').trim()));
}

/**
 * What the package says about its slides from outside them: the list of slide titles and counts,
 * the picture of the first slide, and a document title taken from a removed one. All optional parts
 * that PowerPoint writes anew when it saves.
 */
function forgetSlideTraces(pack: OfficePackage, removedLines: ReadonlySet<string>): void {
  for (const { type, part } of relationshipsOf(pack, '')) {
    if (type.endsWith('/thumbnail')) {
      const relations = readPart(pack, ROOT_RELS_PART);
      removeNodes(elements(relations, 'Relationship'), (node) =>
        (node.getAttribute('Type') ?? '').endsWith('/thumbnail'),
      );
      writePart(pack, ROOT_RELS_PART, relations);
    } else if (type.endsWith('/extended-properties') && pack.has(part)) {
      const document = readPart(pack, part);
      const stale = ['TitlesOfParts', 'HeadingPairs', 'Slides', 'HiddenSlides', 'Notes'];
      const counts = ['Words', 'Paragraphs'];
      removeNodes(
        [...stale, ...counts].flatMap((name) => elements(document, name)),
        () => true,
      );
      writePart(pack, part, document);
    } else if (type.endsWith('/core-properties') && pack.has(part)) {
      const document = readPart(pack, part);
      removeNodes(elements(document, 'title'), (node) =>
        removedLines.has((node.textContent ?? '').trim()),
      );
      writePart(pack, part, document);
    }
  }
}

/** Keeps, drops or reorders slides; theme, masters and every kept slide stay as they were. */
export function arrangeSlides(pack: OfficePackage, op: FileOp): void {
  const slides = slidesOf(pack);
  const kept = wantedOrder(op, slides.length).map((position) => slides[position - 1] as SlideRef);
  const removed = slides.filter((slide) => !kept.includes(slide));
  assertNoLinksInto(pack, kept, removed);
  rewritePresentation(pack, kept, removed);
  if (removed.length === 0) {
    return;
  }
  const removedLines = linesOf(pack, removed);
  const others = relationshipsOf(pack, PRESENTATION_PART).filter(
    (target) => target.type.endsWith('/viewProps') && pack.has(target.part),
  );
  for (const part of [PRESENTATION_PART, ...others.map((target) => target.part)]) {
    unlink(pack, part, removed);
  }
  forgetSlideTraces(pack, removedLines);
  dropUnreachableParts(pack);
  if (removed.some((slide) => pack.has(slide.part))) {
    // Something else still points at it: deleting it only from the list would be a false promise.
    throw new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
  }
}
