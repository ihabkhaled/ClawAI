// Deterministic stratified sampling over language and category (topic).
import crypto from 'node:crypto';

function seededRank(seed, id) {
  return crypto.createHash('sha256').update(`${seed}:${id}`).digest('hex');
}

/**
 * Picks `size` cases so that languages and categories are covered evenly. Each
 * step takes the case whose language AND category are least covered relative to
 * their size in the full set; ties break on a seeded hash, so the same seed and
 * set always give the same sample (a baseline can be re-run case for case).
 */
export function stratifiedSample(cases, size, seed = 'b9') {
  if (!Number.isInteger(size) || size < 1)
    throw new Error('sample size must be a positive integer');
  const totals = { lang: new Map(), category: new Map() };
  for (const c of cases) {
    totals.lang.set(c.lang, (totals.lang.get(c.lang) ?? 0) + 1);
    totals.category.set(c.category, (totals.category.get(c.category) ?? 0) + 1);
  }
  const picked = { lang: new Map(), category: new Map() };
  const rank = new Map(cases.map((c) => [c.id, seededRank(seed, c.id)]));
  const remaining = [...cases];
  const out = [];
  const target = Math.min(size, cases.length);
  while (out.length < target) {
    let bestIndex = 0;
    let bestKey = null;
    for (let i = 0; i < remaining.length; i += 1) {
      const c = remaining[i];
      const l = picked.lang.get(c.lang) ?? 0;
      const k = picked.category.get(c.category) ?? 0;
      // Uncovered strata first, then the smallest covered share.
      const uncovered = (l === 0 ? 1 : 0) + (k === 0 ? 1 : 0);
      const share = l / totals.lang.get(c.lang) + k / totals.category.get(c.category);
      const key = [-uncovered, share, rank.get(c.id)];
      if (bestKey === null || compareKeys(key, bestKey) < 0) {
        bestKey = key;
        bestIndex = i;
      }
    }
    const [chosen] = remaining.splice(bestIndex, 1);
    picked.lang.set(chosen.lang, (picked.lang.get(chosen.lang) ?? 0) + 1);
    picked.category.set(chosen.category, (picked.category.get(chosen.category) ?? 0) + 1);
    out.push(chosen);
  }
  return out;
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/** Round-robin across categories so --limit N yields a representative slice. */
export function interleave(cases) {
  const byCat = new Map();
  for (const c of cases) {
    if (!byCat.has(c.category)) byCat.set(c.category, []);
    byCat.get(c.category).push(c);
  }
  const queues = [...byCat.values()];
  const out = [];
  for (let i = 0; out.length < cases.length; i += 1) {
    for (const q of queues) if (i < q.length) out.push(q[i]);
  }
  return out;
}
