import { useCallback, useRef } from 'react';

/** One `Idempotency-Key` per distinct request, so a retried press can never create a second one. */
export function useIdempotencyKey(): (request: unknown) => string {
  const last = useRef<{ fingerprint: string; key: string } | null>(null);
  return useCallback((request: unknown): string => {
    const fingerprint = JSON.stringify(request);
    if (last.current?.fingerprint !== fingerprint) {
      last.current = { fingerprint, key: crypto.randomUUID() };
    }
    return last.current.key;
  }, []);
}
