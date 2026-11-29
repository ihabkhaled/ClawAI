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
