import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { renderInProcess, VisualFormat } from '../../visuals';
import { TYPST_FONT_DIRECTORIES } from '../constants/document-render.constants';
import type { FileRenderLimits } from '../types/file-render.types';
import { parseCompleteDocument } from '../utilities/content-completeness.utility';
import { defaultFileRenderLimits } from '../utilities/file-render-limits.utility';
import { documentMeta } from '../utilities/markdown-document.utility';
import { renderTypstDocument } from '../utilities/typst-document.utility';

/**
 * Markdown to PDF through Typst (F3, ADR-107).
 *
 * pdfkit drew each line in Helvetica, which has no Arabic, Hindi, Thai or CJK
 * glyphs, and printed tables, code fences and `**bold**` as raw Markdown.
 * Typst shapes every script with the fonts in the image, runs right to left
 * where the text does, and lays out tables and code. It is a sandbox with no
 * network or shell. Its workspace is an empty directory, so the one thing it
 * can read, files under the workspace, is nothing.
 *
 * It runs in its own process: Typst is synchronous native code, and 50,000 combining accents took
 * it to 5 GB inside the service. A failure never carries the source, which is the user's answer.
 */
export const convertToPdf = async (
  markdown: string,
  title: string | null,
  limits: FileRenderLimits = defaultFileRenderLimits(),
  signal?: AbortSignal,
): Promise<Buffer> => {
  const blocks = parseCompleteDocument(markdown, limits);
  const source = renderTypstDocument(blocks, documentMeta(blocks, title));
  const workspace = await mkdtemp(join(tmpdir(), 'claw-typst-'));
  try {
    const { files } = await renderInProcess(
      {
        source,
        formats: [VisualFormat.PDF],
        pngScale: 1,
        workspace,
        fontDirectories: [...TYPST_FONT_DIRECTORIES],
      },
      {
        timeoutMs: limits.pdfTimeoutMs,
        memoryMb: limits.pdfHeapMb,
        maxProcessMb: limits.pdfMaxProcessMb,
        signal,
      },
    );
    return Buffer.from(files[VisualFormat.PDF] ?? []);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
};
