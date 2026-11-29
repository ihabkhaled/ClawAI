import vm from 'node:vm';

import { PATTERN_WATCHDOG_SOURCE } from './policy-regex.constants';

/**
 * The one sandbox `runWithinPatternBudget` times patterns in, built once. `task`
 * is set for the length of one synchronous call.
 */
export const PATTERN_WATCHDOG: { task: (() => unknown) | null } = { task: null };
export const PATTERN_WATCHDOG_CONTEXT = vm.createContext(PATTERN_WATCHDOG);
/** Compiled from a constant: nothing a user wrote is ever compiled. */
export const PATTERN_WATCHDOG_SCRIPT = new vm.Script(PATTERN_WATCHDOG_SOURCE);
