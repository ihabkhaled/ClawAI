import { FileErrorCode } from '@claw/shared-types';

import type { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import type { ToolResult } from '../../core/types/process.types';
import { OcrRefusal } from './ocr.error';
import type { OcrContext } from './ocr.types';

/** Time left for the next tool; refuses when the job's time is used up or it was cancelled. */
export function remainingMs(context: OcrContext): number {
  const left = context.deadline - Date.now();
  if (left <= 0 || context.job.signal.aborted) {
    throw new OcrRefusal(FileErrorCode.TIMEOUT);
  }
  return left;
}

/** Runs one program inside the job's limits. Time-outs and a missing program are refusals. */
export async function runOcrTool(
  context: OcrContext,
  tool: ExternalTool,
  args: readonly string[],
  maxMs: number = Number.POSITIVE_INFINITY,
): Promise<ToolResult> {
  const { job } = context;
  const result = await context.run(tool, args, {
    cwd: job.scratchDir,
    timeoutMs: Math.min(remainingMs(context), maxMs),
    maxMemoryBytes: job.limits.maxMemoryBytes,
    maxFileBytes: job.limits.maxOutputBytes,
    maxStdoutBytes: job.limits.maxOutputBytes,
    signal: job.signal,
  });
  if (result.status === ToolStatus.TIMED_OUT || result.status === ToolStatus.ABORTED) {
    throw new OcrRefusal(FileErrorCode.TIMEOUT);
  }
  if (result.status === ToolStatus.SPAWN_FAILED) {
    throw new OcrRefusal(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  if (result.status === ToolStatus.OUTPUT_LIMIT) {
    throw new OcrRefusal(FileErrorCode.LIMIT_EXCEEDED, {
      limit: 'outputBytes',
      max: job.limits.maxOutputBytes,
    });
  }
  return result;
}
