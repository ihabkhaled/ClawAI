import {
  GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT,
  GENERATION_CONCURRENCY_MAX_PER_USER_ENV,
} from '../constants/generation-concurrency.constants';

/**
 * Reads the per-user AI-generation concurrency cap from its env override, falling back to the
 * default for anything unset, non-numeric or non-positive
 * (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §3).
 */
export function resolveMaxConcurrentGenerationsPerUser(): number {
  // The key is always this file's own literal constant above, never attacker/request-derived.
  // eslint-disable-next-line security/detect-object-injection
  const raw = Number(process.env[GENERATION_CONCURRENCY_MAX_PER_USER_ENV]);
  return Number.isInteger(raw) && raw > 0 ? raw : GENERATION_CONCURRENCY_MAX_PER_USER_DEFAULT;
}
