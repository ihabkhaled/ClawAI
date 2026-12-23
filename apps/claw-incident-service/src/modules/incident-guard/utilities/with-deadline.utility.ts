import { IncidentDeadlineError } from '../errors/incident-deadline.error';

/** Waits at most `timeoutMs` for the work, then rejects. The Redis client itself would queue a command forever. */
export async function withDeadline<T>(work: () => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new IncidentDeadlineError());
    }, timeoutMs);
  });
  try {
    return await Promise.race([work(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
