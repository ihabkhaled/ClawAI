export interface BoundedProcessOptions {
  /** Hard wall-clock limit; the child's process group is SIGKILLed when reached. */
  timeoutMs: number;
  /** Largest stdout kept; the child is killed when exceeded. */
  maxOutputBytes: number;
  /** Aborting it kills the child's process group and rejects with PROCESS_ABORTED. */
  signal?: AbortSignal;
  /** No byte on stdout or stderr for this long kills the child and rejects with PROCESS_STALLED. */
  stallTimeoutMs?: number;
  /**
   * Called for every non-empty stderr line (split on `\n` or `\r`, so progress output counts), cut
   * at PROCESS_STDERR_LINE_MAX_CHARS. A line is UNTRUSTED (a tool echoes titles and links): never
   * log it. A throwing callback kills the child and rejects with PROCESS_CALLBACK_FAILED.
   */
  onStderrLine?: (line: string) => void;
}

export interface BoundedProcessResult {
  exitCode: number | null;
  stdout: Buffer;
  /** Last bytes of stderr, for a log line. Never contains secrets: ffmpeg args carry none. */
  stderrTail: string;
}

export interface SpawnProcessOptions {
  /**
   * Starts the child as the leader of its own process group (POSIX only), so
   * `killProcessGroup` also ends the processes the child started.
   */
  ownProcessGroup?: boolean;
}

/** Turns a stream of text chunks into lines. */
export interface LineReader {
  push(text: string): void;
  /** Emits what is left after the last line break. */
  flush(): void;
}
