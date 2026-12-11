/**
 * Entry point `src/main.ts` discovers for the scheduled operations jobs (ADR-284): the outside-in
 * exposure check, deployment markers, the exploit watch and the monthly posture record. The code is
 * in `src/operations/`.
 */
import { startOperations } from '../../operations/start-operations';

const running: { stop: (() => void) | undefined } = { stop: undefined };

export function start(): void {
  running.stop ??= startOperations();
}

export function stop(): void {
  running.stop?.();
  running.stop = undefined;
}
