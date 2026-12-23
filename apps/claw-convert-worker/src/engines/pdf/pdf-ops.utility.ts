import { FileErrorCode, type FileOp, FileOpType, type FilePageRange } from '@claw/shared-types';
import { PDFDict, type PDFDocument, PDFName } from 'pdf-lib';

import { fail, overLimit, refuse } from './pdf-failure';
import { fillForm, readFormRows } from './pdf-form.utility';
import { PdfReason } from './pdf-reason.enum';
import { loadPdf, savePdf } from './pdf-sanitise.utility';
import { stamp } from './pdf-stamp.utility';
import { nextPath, qpdf } from './pdf-tool.utility';
import { PAGE_STEPS, ROTATIONS } from './pdf.constants';
import type { PdfDocumentState, PdfSanitiseReport, PdfSession } from './pdf.types';

function checkPage(page: number, pages: number): number {
  return Number.isInteger(page) && page >= 1 && page <= pages
    ? page
    : refuse(PdfReason.PAGE_OUT_OF_RANGE, { limit: pages, got: Number(page) });
}

/** The page numbers the ranges name, in the order given, bounds checked before anything expands. */
export function pagesOf(ranges: readonly FilePageRange[], pages: number): number[] {
  const selected: number[] = [];
  for (const range of ranges) {
    const from = checkPage(range.from, pages);
    const to = checkPage(range.to, pages);
    if (to < from) {
      refuse(PdfReason.PAGE_OUT_OF_RANGE, { limit: pages, got: to });
    }
    for (let page = from; page <= to; page += 1) {
      selected.push(page);
    }
    if (selected.length > pages) {
      overLimit(pages, selected.length, 'pages');
    }
  }
  return selected.length > 0 ? selected : refuse(PdfReason.NO_PAGES_LEFT);
}

/** `1-3,5` for qpdf, built from numbers only. */
export function pageList(pages: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const page of pages) {
    const last = runs.at(-1);
    if (last && page === last[1] + 1) {
      last[1] = page;
    } else {
      runs.push([page, page]);
    }
  }
  return runs
    .map(([from, to]) => (from === to ? String(from) : `${String(from)}-${String(to)}`))
    .join(',');
}

export function isPermutation(order: readonly number[], size: number): boolean {
  return (
    order.length === size &&
    new Set(order).size === size &&
    order.every((value) => Number.isInteger(value) && value >= 1 && value <= size)
  );
}

/**
 * A document talks about its pages outside them: bookmarks, the text alternatives of the tag tree,
 * named destinations, page labels, article threads. None of it says which page it quotes in a way
 * that can be trusted, so once a page is gone all of it goes, and so does any page object that
 * something (a link, a form field) still points at.
 */
export function forgetRemovedPages(document: PDFDocument): void {
  const tellTale = ['Outlines', 'StructTreeRoot', 'MarkInfo', 'Names', 'Dests', 'Threads'];
  for (const key of [...tellTale, 'PageLabels']) {
    document.catalog.delete(PDFName.of(key));
  }
  const pages = document.getPages();
  const kept = new Set(pages.map((page) => page.ref));
  for (const page of pages) {
    page.node.delete(PDFName.of('B'));
  }
  for (const [ref, value] of document.context.enumerateIndirectObjects()) {
    const isPage = value instanceof PDFDict && value.get(PDFName.of('Type')) === PDFName.of('Page');
    if (isPage && !kept.has(ref)) {
      document.context.delete(ref);
    }
  }
}

async function select(
  session: PdfSession,
  source: PdfDocumentState,
  pages: readonly number[],
): Promise<PdfDocumentState> {
  const output = nextPath(session, session.tmpDir, 'pdf');
  await qpdf(session, [source.path, '--pages', '.', pageList(pages), '--', output]);
  if (new Set(pages).size === source.pages) {
    return { path: output, pages: pages.length };
  }
  const document = await loadPdf(output);
  forgetRemovedPages(document);
  // The final qpdf rewrite drops everything this leaves unreferenced.
  const clean = nextPath(session, session.tmpDir, 'pdf');
  await savePdf(document, clean);
  return { path: clean, pages: pages.length };
}

async function keepPages(
  session: PdfSession,
  source: PdfDocumentState,
  op: Extract<FileOp, { type: FileOpType.PAGES }>,
): Promise<PdfDocumentState> {
  const named = pagesOf(op.ranges, source.pages);
  if (op.drop !== true) {
    return select(session, source, named);
  }
  const dropped = new Set(named);
  const all = Array.from({ length: source.pages }, (_, index) => index + 1);
  const kept = all.filter((page) => !dropped.has(page));
  return kept.length > 0 ? select(session, source, kept) : refuse(PdfReason.NO_PAGES_LEFT);
}

async function rotate(
  session: PdfSession,
  source: PdfDocumentState,
  op: Extract<FileOp, { type: FileOpType.ROTATE }>,
): Promise<PdfDocumentState> {
  if (!ROTATIONS.includes(op.degrees)) {
    fail(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const ranges = op.ranges ?? [{ from: 1, to: source.pages }];
  const pages = pageList(pagesOf(ranges, source.pages));
  const output = nextPath(session, session.tmpDir, 'pdf');
  await qpdf(session, [source.path, `--rotate=+${String(op.degrees)}:${pages}`, '--', output]);
  return { path: output, pages: source.pages };
}

async function split(
  session: PdfSession,
  source: PdfDocumentState,
  op: Extract<FileOp, { type: FileOpType.SPLIT }>,
): Promise<PdfDocumentState[]> {
  const every = op.every ?? 1;
  if (op.byColumn !== undefined || !Number.isInteger(every) || every < 1) {
    fail(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  const count = Math.ceil(source.pages / every);
  if (count < 2) {
    refuse(PdfReason.NOTHING_TO_SPLIT, { got: source.pages });
  }
  const { maxOutputFiles } = session.job.limits;
  if (count > maxOutputFiles) {
    overLimit(maxOutputFiles, count, 'outputFiles');
  }
  const parts: PdfDocumentState[] = [];
  for (let start = 1; start <= source.pages; start += every) {
    const length = Math.min(every, source.pages - start + 1);
    const pages = Array.from({ length }, (_, index) => start + index);
    parts.push(await select(session, source, pages));
  }
  return parts;
}

/** One filled copy of the form per row of data (`inputs[1]`). */
async function mailMerge(
  session: PdfSession,
  source: PdfDocumentState,
  report: PdfSanitiseReport,
): Promise<PdfDocumentState[]> {
  if (report.hadXfa) {
    fail(FileErrorCode.XFA_FORM);
  }
  const data = session.job.inputs[1];
  if (data === undefined) {
    return fail(FileErrorCode.SOURCE_MISSING);
  }
  const { maxOutputFiles, maxEntries } = session.job.limits;
  const rows = await readFormRows(data, maxOutputFiles, maxEntries);
  const filled: PdfDocumentState[] = [];
  for (const row of rows) {
    const document = await loadPdf(source.path);
    await fillForm(document, row);
    const output = nextPath(session, session.tmpDir, 'pdf');
    await savePdf(document, output);
    filled.push({ path: output, pages: source.pages });
  }
  return filled;
}

async function applyOne(
  session: PdfSession,
  source: PdfDocumentState,
  op: FileOp,
  report: PdfSanitiseReport,
): Promise<PdfDocumentState[]> {
  switch (op.type) {
    case FileOpType.PAGES: {
      return [await keepPages(session, source, op)];
    }
    case FileOpType.REORDER: {
      return isPermutation(op.order, source.pages)
        ? [await select(session, source, op.order)]
        : refuse(PdfReason.ORDER_INCOMPLETE, { limit: source.pages, got: op.order.length });
    }
    case FileOpType.ROTATE: {
      return [await rotate(session, source, op)];
    }
    case FileOpType.SPLIT: {
      return split(session, source, op);
    }
    case FileOpType.MAIL_MERGE: {
      return mailMerge(session, source, report);
    }
    case FileOpType.PAGE_NUMBERS:
    case FileOpType.WATERMARK: {
      return [await stamp(session, source, op)];
    }
    default: {
      // Merge, password, compression and metadata are handled around the page steps.
      return [source];
    }
  }
}

/** Applies the ops in the order given; each sees what the one before it made. */
export async function applyOps(
  session: PdfSession,
  source: PdfDocumentState,
  report: PdfSanitiseReport,
): Promise<PdfDocumentState[]> {
  let documents: PdfDocumentState[] = [source];
  for (const op of session.job.ops) {
    if (!PAGE_STEPS.includes(op.type)) {
      continue;
    }
    const [current, ...others] = documents;
    // Splitting or mail merge must be the last page step.
    if (current === undefined || others.length > 0) {
      fail(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    documents = await applyOne(session, current, op, report);
  }
  return documents;
}
