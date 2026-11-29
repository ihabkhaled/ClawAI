import { POLICY_PATTERN_LINE_TERMINATORS } from '../constants/policy-regex.constants';

/**
 * Whether a policy pattern has the nested-quantifier shape `( … +) … +`,
 * `( … *) … *` or `( … +) … {` on one line: the same answer the former check,
 * `/(\(.*\+\).*\+|\(.*\*\).*\*|\(.*\+\).*\{)/`, gave. Mirrors agent-service.
 *
 * That check was itself super-linear: from every `(` it rescanned the rest of
 * the line for each candidate group end, so 200,000 characters of `(` held the
 * thread for 41 seconds. The first `(` of a line and the first group end after
 * it leave the most room for everything that must follow, so a few forward
 * searches per line give the same answer. Like `.`, nothing crosses a line break.
 */
export function hasSuspiciousNestedQuantifier(pattern: string): boolean {
  let lineStart = 0;
  while (lineStart <= pattern.length) {
    let lineEnd = lineStart;
    while (
      lineEnd < pattern.length &&
      !POLICY_PATTERN_LINE_TERMINATORS.includes(pattern.charAt(lineEnd))
    ) {
      lineEnd += 1;
    }
    if (lineHasNestedQuantifier(pattern.slice(lineStart, lineEnd))) return true;
    lineStart = lineEnd + 1;
  }
  return false;
}

function lineHasNestedQuantifier(line: string): boolean {
  const open = line.indexOf('(');
  if (open === -1) return false;
  const plusGroupEnd = line.indexOf('+)', open + 1);
  if (plusGroupEnd !== -1) {
    const rest = plusGroupEnd + 2;
    if (line.includes('+', rest) || line.includes('{', rest)) return true;
  }
  const starGroupEnd = line.indexOf('*)', open + 1);
  return starGroupEnd !== -1 && line.includes('*', starGroupEnd + 2);
}
