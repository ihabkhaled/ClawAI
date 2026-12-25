/**
 * A read that only adds something beside the work at hand: when it fails, the given value stands in and the work
 * goes on. An answer or a save is never lost to it.
 */
export async function readOrElse<T>(
  read: () => Promise<T>,
  otherwise: T,
  onFailure: (reason: string) => void,
): Promise<T> {
  try {
    return await read();
  } catch (error: unknown) {
    onFailure(error instanceof Error ? error.message : 'unknown error');
    return otherwise;
  }
}
