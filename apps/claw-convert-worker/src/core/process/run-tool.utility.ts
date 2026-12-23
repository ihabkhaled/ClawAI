import type { ExternalTool } from '../enums/external-tool.enum';
import type { ToolRequest, ToolResult } from '../types/process.types';
import { runProcess } from './run-process.utility';

/**
 * What engines call. Only the listed programs, only argument arrays. Arguments must be numbers,
 * enums or paths the worker made itself; never a file name or any text from a user or a model.
 */
export function runTool(
  tool: ExternalTool,
  args: readonly string[],
  options: Omit<ToolRequest, 'command' | 'args'>,
): Promise<ToolResult> {
  return runProcess({ ...options, command: tool, args });
}
