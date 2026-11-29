/**
 * Constants for policy regex compilation safety.
 * See `src/common/utilities/policy-regex.utility.ts` for usage.
 */
export const MAX_POLICY_PATTERN_LENGTH = 256;

/**
 * The characters `.` never matches (no `s` flag). The nested-quantifier check
 * (`nested-quantifier.utility.ts`) looks at one line at a time, as the pattern
 * `/(\(.*\+\).*\+|\(.*\*\).*\*|\(.*\+\).*\{)/` it replaced did.
 */
export const POLICY_PATTERN_LINE_TERMINATORS = '\n\r\u2028\u2029';

/**
 * The longest text a written pattern (recipe `~=`, any access-policy regex) is
 * run on. It equals the command limit of the command routes, so no valid command
 * is refused. Longer text is refused, never truncated.
 *
 * The length alone bounds QUADRATIC patterns only (measured 2026-11-29, Node 24,
 * one run on hostile text of this length: about 5 ms; at 100,000 characters
 * about 3 s). Shapes the nested-quantifier check allows are also cubic (7 s at
 * 4,096 characters), quartic (2 s at 512) and exponential (`(a|a)*$` and
 * `(a*)+$` pass 1 s at 25 to 38 characters), so every written pattern also runs
 * under the time limits below.
 */
export const MAX_POLICY_INPUT_LENGTH = 4096;

/**
 * Hard limit for one pattern run. The slowest ordinary shape on input of the
 * limit (quadratic) takes about 5 ms, twenty times less.
 */
export const PATTERN_RUN_TIMEOUT_MS = 100;

/**
 * All the time one request may spend inside patterns, over every rule, glob and
 * `~=` it runs (a recipe run passes one budget through its ready steps). One run
 * is granted at most what is left.
 *
 * The watchdog's own start-up is NOT charged: it is about 0.1 ms on an idle
 * machine, but it waits for a free processor, so on a saturated one it is tens of
 * milliseconds (median 17 ms with every core busy, 84 ms with twice as many busy
 * threads, 2026-11-29, 28 cores). Charging it refused an ordinary command under
 * load. `PATTERN_REQUEST_MAX_RUNS` bounds it instead.
 */
export const PATTERN_REQUEST_BUDGET_MS = 250;

/**
 * The most bounded runs one request may start, so that many rules cannot add up
 * to seconds of watchdog start-up: about 0.2 s in the container and 0.35 s on
 * Windows when idle. 100 file-delete assessments under the seeded rules start 400
 * (measured 2026-11-29).
 */
export const PATTERN_REQUEST_MAX_RUNS = 2000;

/** What Node's `vm` throws when `timeout` passes. */
export const PATTERN_TIMEOUT_ERROR_CODE = 'ERR_SCRIPT_EXECUTION_TIMEOUT';

/** The whole watchdog script. A constant: nothing a user wrote is ever compiled. */
export const PATTERN_WATCHDOG_SOURCE = 'task()';

/** How `picomatch` reads a policy glob. */
export const POLICY_GLOB_OPTIONS = { nocase: true, dot: true };
