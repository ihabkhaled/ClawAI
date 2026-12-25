import { performance } from 'node:perf_hooks';

import {
  PATTERN_REQUEST_BUDGET_MS,
  PATTERN_REQUEST_MAX_RUNS,
  PATTERN_RUN_TIMEOUT_MS,
  PATTERN_TIMEOUT_ERROR_CODE,
} from '../constants/policy-regex.constants';
import {
  PATTERN_WATCHDOG,
  PATTERN_WATCHDOG_CONTEXT,
  PATTERN_WATCHDOG_SCRIPT,
} from '../constants/pattern-watchdog.constants';
import { PolicyPatternTimeoutException } from '../errors/policy-pattern-timeout.exception';
import type { PatternBudget } from '../types/pattern-budget.types';

/**
 * Runs a written pattern under a hard time limit.
 *
 * `node:vm` is used ONLY as a watchdog. The script is a constant that calls the
 * function handed to it, so no pattern and no matched text is ever compiled as
 * code. When `timeout` passes, V8 stops whatever the call is doing, a
 * backtracking regular expression included (checked 2026-11-29 on Node 24 and on
 * Node 26 in the container, before and after native compilation).
 *
 * `task` must be synchronous and change nothing: it can be stopped anywhere.
 */
/** One per request: every pattern the request runs draws on the same time. */
export function createPatternBudget(): PatternBudget {
  return { spentMs: 0, runs: 0 };
}

/**
 * The result of `task`. Throws `PolicyPatternTimeoutException` when it passes
 * `PATTERN_RUN_TIMEOUT_MS`, or what is left of the request's
 * `PATTERN_REQUEST_BUDGET_MS`, and without running it when no time or no run is
 * left. Any other error of `task` is passed on.
 */
export function runWithinPatternBudget<T>(budget: PatternBudget, task: () => T): T {
  const { runMs = PATTERN_RUN_TIMEOUT_MS, requestMs = PATTERN_REQUEST_BUDGET_MS } = budget;
  const timeout = Math.min(runMs, Math.floor(requestMs - budget.spentMs));
  if (timeout < 1 || budget.runs >= PATTERN_REQUEST_MAX_RUNS) {
    throw new PolicyPatternTimeoutException();
  }
  budget.runs += 1;
  const started = performance.now();
  // Measured inside the task, so the watchdog's start-up is not charged.
  let usedMs: number | undefined;
  PATTERN_WATCHDOG.task = (): T => {
    const begun = performance.now();
    const result = task();
    usedMs = performance.now() - begun;
    return result;
  };
  try {
    return PATTERN_WATCHDOG_SCRIPT.runInContext(PATTERN_WATCHDOG_CONTEXT, { timeout }) as T;
  } catch (error) {
    if (!isWatchdogTimeout(error)) throw error;
    usedMs = timeout;
    throw new PolicyPatternTimeoutException();
  } finally {
    PATTERN_WATCHDOG.task = null;
    budget.spentMs += usedMs ?? performance.now() - started;
  }
}

function isWatchdogTimeout(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PATTERN_TIMEOUT_ERROR_CODE
  );
}
