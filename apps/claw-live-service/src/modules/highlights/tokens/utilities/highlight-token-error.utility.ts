/** The name of a failure, never its message (a message may carry a URL or provider text). */
export function highlightTokenErrorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
