/* oxlint-disable security/detect-non-literal-fs-filename -- worker-named inputs, engine-named outputs */
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';

import { FileErrorCode, type FileJob } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { runTool } from '../../core/process/run-tool.utility';
import type { ToolResult } from '../../core/types/process.types';
import { CompareReason } from './compare.enum';
import { assertWithin, CompareError, corrupt } from './compare.error';
import type { TextLine } from './compare.types';

async function tool(
  job: FileJob,
  program: ExternalTool,
  args: readonly string[],
  deadline: number,
): Promise<ToolResult> {
  const timeoutMs = deadline - Date.now();
  if (timeoutMs <= 0 || job.signal.aborted) {
    throw new CompareError(FileErrorCode.TIMEOUT);
  }
  const result = await runTool(program, args, {
    cwd: job.scratchDir,
    timeoutMs,
    signal: job.signal,
    maxMemoryBytes: job.limits.maxMemoryBytes,
    maxFileBytes: job.limits.maxOutputBytes,
  });
  if (result.status === ToolStatus.OK) {
    return result;
  }
  if (result.status === ToolStatus.TIMED_OUT || result.status === ToolStatus.ABORTED) {
    throw new CompareError(FileErrorCode.TIMEOUT);
  }
  if (result.status === ToolStatus.SPAWN_FAILED) {
    throw new CompareError(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (result.stderr.includes('Incorrect password')) {
    throw new CompareError(FileErrorCode.PASSWORD_REQUIRED);
  }
  throw corrupt(CompareReason.UNREADABLE);
}

/** The text layer of a PDF, page by page. A scan has none and is refused, never "identical". */
export async function readPdfLines(
  job: FileJob,
  input: string,
  index: number,
  maxTextBytes: number,
  deadline: number,
): Promise<TextLine[]> {
  const info = await tool(job, ExternalTool.PDFINFO, [input], deadline);
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info.stdout.toString('latin1'))?.[1]);
  if (!(pages >= 1)) {
    throw corrupt(CompareReason.UNREADABLE);
  }
  assertWithin('pages', pages, job.limits.maxPages);
  const target = path.join(job.scratchDir, `compare-pdf-${String(index)}.txt`);
  await tool(job, ExternalTool.PDFTOTEXT, ['-enc', 'UTF-8', '-layout', input, target], deadline);
  const bytes = await readFile(target);
  await rm(target, { force: true });
  assertWithin('textBytes', bytes.length, maxTextBytes);
  // pdftotext ends every page with a form feed.
  const lines = bytes
    .toString('utf8')
    .split('\f')
    .flatMap((page, number) =>
      page
        .split(/\r?\n/)
        .filter((text) => text.trim() !== '')
        .map((text, position) => ({ text, page: number + 1, line: position + 1 })),
    );
  if (lines.length === 0) {
    const reason = CompareReason.NO_TEXT_LAYER;
    throw new CompareError(FileErrorCode.UNSUPPORTED_SOURCE, { reason });
  }
  return lines;
}
