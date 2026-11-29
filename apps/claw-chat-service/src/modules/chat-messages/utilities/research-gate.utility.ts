import { firstToLastBraceSpan } from '../../../common/utilities/brace-span.utility';
import type { ResearchGateVerdict } from '../types/research-gate.types';

/**
 * Reads the classifier's reply.
 *
 * Fails CLOSED — anything unparseable means no web access. The classifier runs
 * on every turn, so a flaky or overloaded model must degrade into "answer
 * normally", never into "search every time". Searching on a malformed reply is
 * how a gate meant to REDUCE lookups ends up causing them.
 */
export function parseResearchGateVerdict(raw: string): ResearchGateVerdict {
  // First `{` to last `}` in one linear read (the greedy regex it replaces was
  // quadratic on a reply full of unclosed braces).
  const object = firstToLastBraceSpan(raw);
  if (object === null) {
    return { needsWeb: false, reason: 'unparseable' };
  }
  try {
    const parsed = JSON.parse(object) as { needsWeb?: unknown; reason?: unknown };
    return {
      needsWeb: parsed.needsWeb === true,
      reason: typeof parsed.reason === 'string' ? parsed.reason : 'no reason given',
    };
  } catch {
    return { needsWeb: false, reason: 'invalid json' };
  }
}
