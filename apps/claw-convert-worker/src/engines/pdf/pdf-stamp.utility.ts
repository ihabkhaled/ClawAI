import { FileErrorCode, type FileOp, type FileOpType } from '@claw/shared-types';
import { degrees, type PDFDocument, type PDFPage, StandardFonts } from 'pdf-lib';

import { fail, overLimit, refuse } from './pdf-failure';
import { PdfReason } from './pdf-reason.enum';
import { loadPdf, savePdf } from './pdf-sanitise.utility';
import { nextPath } from './pdf-tool.utility';
import { drawWords } from './pdf-words.utility';
import { MAX_PAGE_NUMBER, PAGE_NUMBER, WATERMARK_SHARE } from './pdf.constants';
import type { PdfDocumentState, PdfSession, PdfVisiblePage } from './pdf.types';

/** The page as a reader sees it: cropped and turned. */
function visiblePage(page: PDFPage): PdfVisiblePage {
  const box = page.getCropBox();
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  const sideways = turn === 90 || turn === 270;
  return {
    turn,
    width: sideways ? box.height : box.width,
    height: sideways ? box.width : box.height,
    // Where `right` and `up` from the lower left corner on screen are on the paper.
    place: (right, up) => {
      switch (turn) {
        case 90: {
          return { x: box.x + box.width - up, y: box.y + right };
        }
        case 180: {
          return { x: box.x + box.width - right, y: box.y + box.height - up };
        }
        case 270: {
          return { x: box.x + up, y: box.y + box.height - right };
        }
        default: {
          return { x: box.x + right, y: box.y + up };
        }
      }
    },
  };
}

async function numberPages(document: PDFDocument, start: number): Promise<void> {
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const [index, page] of document.getPages().entries()) {
    const text = String(start + index);
    const seen = visiblePage(page);
    const left = (seen.width - font.widthOfTextAtSize(text, PAGE_NUMBER.SIZE)) / 2;
    page.drawText(text, {
      ...seen.place(left, PAGE_NUMBER.MARGIN),
      size: PAGE_NUMBER.SIZE,
      font,
      rotate: degrees(seen.turn),
    });
  }
}

/** Pale words along the diagonal, over the page, so a scan does not hide them. */
async function drawWatermark(document: PDFDocument, words: string, opacity: number): Promise<void> {
  // The size is only the sharpness here: each page scales the one picture to itself.
  const drawn = await drawWords(words, 48);
  const image = await document.embedPng(drawn.png);
  for (const page of document.getPages()) {
    const seen = visiblePage(page);
    const angle = Math.atan2(seen.height, seen.width);
    const scale = Math.min(
      (Math.hypot(seen.width, seen.height) * WATERMARK_SHARE.LENGTH) / drawn.width,
      (seen.height * WATERMARK_SHARE.HEIGHT) / drawn.height,
    );
    const [width, height] = [drawn.width * scale, drawn.height * scale];
    // From the middle of the page back to the lower left corner of the tilted picture.
    const right = seen.width / 2 - (width * Math.cos(angle) - height * Math.sin(angle)) / 2;
    const up = seen.height / 2 - (width * Math.sin(angle) + height * Math.cos(angle)) / 2;
    page.drawImage(image, {
      ...seen.place(right, up),
      width,
      height,
      opacity,
      rotate: degrees((angle * 180) / Math.PI + seen.turn),
    });
  }
}

/** Page numbers or a watermark on every page. */
export async function stamp(
  session: PdfSession,
  source: PdfDocumentState,
  op: Extract<FileOp, { type: FileOpType.PAGE_NUMBERS | FileOpType.WATERMARK }>,
): Promise<PdfDocumentState> {
  const document = await loadPdf(source.path);
  if ('text' in op) {
    const words = String(op.text)
      .replaceAll(/[\s\p{C}]+/gu, ' ')
      .trim();
    const { watermarkMaxChars, watermarkOpacityPercent } = session.values;
    const { length } = [...words];
    if (length === 0) {
      refuse(PdfReason.WATERMARK_UNUSABLE);
    }
    if (length > watermarkMaxChars) {
      overLimit(watermarkMaxChars, length, 'characters');
    }
    await drawWatermark(document, words, watermarkOpacityPercent / 100).catch(() =>
      refuse(PdfReason.WATERMARK_UNUSABLE),
    );
  } else {
    const start = op.start ?? 1;
    if (!Number.isInteger(start) || start < 0 || start > MAX_PAGE_NUMBER) {
      fail(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    await numberPages(document, start);
  }
  const path = nextPath(session, session.tmpDir, 'pdf');
  await savePdf(document, path);
  return { path, pages: source.pages };
}
