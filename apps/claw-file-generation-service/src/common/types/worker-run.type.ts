/** `stopped` is a timeout or an abort. */
export type WorkerOutcome<TResult> =
  { state: 'done'; result: TResult } | { state: 'stopped' } | { state: 'crashed' };

export type WorkerRunOptions = {
  timeoutMs: number;
  memoryMb: number;
  signal?: AbortSignal | undefined;
};
