/**
 * The monthly posture score: 100, minus points for each thing that is wrong. Every point lost has a
 * named rule, a count and examples, so the score can always be explained (ADR-284).
 */
export interface Counted {
  count: number;
  /** A few of the things counted, as short safe text. */
  examples: string[];
}

export const POSTURE_RULES = [
  /** An attack got content back, or a sign-in worked after an attack, this month. */
  { id: 'attack-succeeded', each: 15, cap: 30 },
  /** A high alert nobody has acknowledged. */
  { id: 'urgent-alert-open', each: 5, cap: 20 },
  /** A lower alert left open for more than a week. */
  { id: 'old-alert-open', each: 1, cap: 10 },
  /** A watcher stopped reporting. */
  { id: 'watcher-silent', each: 10, cap: 20 },
  /** A watcher is alive with nothing to read. */
  { id: 'watcher-blind', each: 3, cap: 15 },
  /** A database, queue, control port or private file reachable from the internet. */
  { id: 'exposure-critical', each: 15, cap: 30 },
  /** A missing security header, weak TLS or an unneeded open port. */
  { id: 'exposure-weakness', each: 3, cap: 12 },
  /** The outside-in check has never run here. */
  { id: 'exposure-not-checked', each: 5, cap: 5 },
  /** A weakness that is being probed and that we run an affected version of. */
  { id: 'probed-weakness-affected', each: 10, cap: 20 },
] as const;

export type PostureRuleId = (typeof POSTURE_RULES)[number]['id'];

export type PostureFacts = Readonly<Record<PostureRuleId, Counted>>;

export interface PostureDeduction extends Counted {
  rule: PostureRuleId;
  points: number;
}

export interface PostureScore {
  score: number;
  /** Largest first. `100 - score` is their total, unless it passes 100. */
  deductions: PostureDeduction[];
}

export function scorePosture(facts: PostureFacts): PostureScore {
  const deductions = POSTURE_RULES.flatMap((rule): PostureDeduction[] => {
    const { count, examples } = facts[rule.id];
    if (count <= 0) return [];
    return [{ rule: rule.id, points: Math.min(rule.cap, count * rule.each), count, examples }];
  }).sort((left, right) => right.points - left.points);
  const lost = deductions.reduce((total, deduction) => total + deduction.points, 0);
  return { score: Math.max(0, 100 - lost), deductions };
}
