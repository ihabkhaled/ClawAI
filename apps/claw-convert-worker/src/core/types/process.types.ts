import type { ToolStatus } from '../enums/tool-status.enum';

export type ToolRequest = {
  command: string;
  /** An argument array. There is no shell and no command string. */
  args: readonly string[];
  /** The job's scratch directory: cwd, HOME and TMPDIR of the tool. */
  cwd: string;
  timeoutMs: number;
  /** Written to the tool's standard input: a password for a tool with no file option, or frames piped to ffmpeg. */
  stdin?: string | Uint8Array;
  /** Memory cap (RLIMIT_DATA, Linux through prlimit). An address-space cap would kill vp9. */
  maxMemoryBytes?: number;
  /** Largest single file the tool may write (Linux, through prlimit). */
  maxFileBytes?: number;
  maxStdoutBytes?: number;
  maxStderrBytes?: number;
  signal?: AbortSignal;
};

export type ToolResult = {
  status: ToolStatus;
  exitCode: number | null;
  stdout: Buffer;
  /** May quote file content, so never log it above debug. */
  stderr: string;
};
