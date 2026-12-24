import path from 'node:path';

import { FileErrorCode } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { runTool } from '../../core/process/run-tool.utility';
import type { ToolResult } from '../../core/types/process.types';
import { fail } from './pdf-failure';
import type { PdfSession } from './pdf.types';

/** A new file name of the engine's own making; nothing of the user's is in it. */
export function nextPath(session: PdfSession, directory: string, extension: string): string {
  session.next += 1;
  return path.join(directory, `${String(session.next).padStart(4, '0')}.${extension}`);
}

/**
 * Runs one program inside the job's time and memory limits. A non-zero exit comes back to the
 * caller, which knows what it means; everything else is already an honest error.
 */
export async function run(
  session: PdfSession,
  tool: ExternalTool,
  args: readonly string[],
): Promise<ToolResult> {
  const { limits, signal, scratchDir } = session.job;
  const timeoutMs = session.deadline - Date.now();
  if (timeoutMs <= 0 || signal.aborted) {
    fail(FileErrorCode.TIMEOUT);
  }
  const result = await runTool(tool, args, {
    cwd: scratchDir,
    timeoutMs,
    signal,
    maxMemoryBytes: limits.maxMemoryBytes,
    maxFileBytes: limits.maxInputBytes + limits.maxOutputBytes,
  });
  if (result.status === ToolStatus.TIMED_OUT || result.status === ToolStatus.ABORTED) {
    fail(FileErrorCode.TIMEOUT);
  }
  if (result.status === ToolStatus.SPAWN_FAILED) {
    fail(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (result.status === ToolStatus.OUTPUT_LIMIT) {
    fail(FileErrorCode.CONVERSION_FAILED);
  }
  return result;
}

/** qpdf that must succeed. Warnings (a repaired file) count as success; the result is re-read. */
export async function qpdf(session: PdfSession, args: readonly string[]): Promise<string> {
  const result = await run(session, ExternalTool.QPDF, ['--warning-exit-0', ...args]);
  if (result.status !== ToolStatus.OK) {
    fail(FileErrorCode.CONVERSION_FAILED);
  }
  return result.stdout.toString('utf8');
}
