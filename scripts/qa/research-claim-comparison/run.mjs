// Measures the research claim comparison (ADR-252) against the labelled corpus with a REAL model.
// Runs inside the research-service dev container (compiled dist, connector key, routing prices):
//   docker cp scripts/qa/research-claim-comparison claw-research-service:/tmp/claim-eval
//   docker exec -e MODEL=models/gemini-3.1-flash-lite -e RUNS=3 claw-research-service \
//     node /tmp/claim-eval/run.mjs
// The model's cost is counted and the script stops before BUDGET_MICRO_USD (default 1 USD).
// It writes no database row and prints no key.
import { readFileSync } from 'node:fs';
import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';

const DIST = process.env.DIST ?? '/app/apps/claw-research-service/dist';
const load = (path) => import(`${DIST}/${path}`);
const { ClaimModelAssessmentManager } = await load(
  'modules/validation/managers/claim-model-assessment.manager.js',
);
const { ClaimModelClient } = await load('modules/validation/clients/claim-model.client.js');
const { withValidation } = await load('modules/validation/utilities/bundle-validation.utility.js');
const { AppConfig } = await load('app/config/app.config.js');
AppConfig.validate();

const PROVIDER = process.env.PROVIDER ?? 'GEMINI';
const MODEL = process.env.MODEL ?? 'models/gemini-3.1-flash-lite';
const RUNS = Number(process.env.RUNS ?? 1);
const BUDGET = Number(process.env.BUDGET_MICRO_USD ?? 1_000_000);
const ONLY = process.env.ONLY ?? '';
const CORPUS = process.env.CORPUS ?? 'corpus.json';
const corpus = JSON.parse(readFileSync(new URL(`./${CORPUS}`, import.meta.url), 'utf8'));

let spent = 0;
let calls = 0;
const client = new ClaimModelClient();
client.candidate = async () => ({ provider: PROVIDER, modelAlias: MODEL });
const ledger = {
  hold: async (request) =>
    spent + request.worstCaseMicroUsd > BUDGET ? 'daily_limit_reached' : null,
  settle: async (_key, _held, spend) => {
    spent += spend.costMicroUsd;
    calls += spend.calls;
  },
};
const settings = {
  current: async () => ({
    settings: { claimCheckDailyCapMicroUsd: BUDGET },
    plans: [],
  }),
};
const manager = new ClaimModelAssessmentManager(client, ledger, settings);

const bundleOf = (entry) => ({
  intent: entry.question,
  workflow: 'SEARCH_THEN_FETCH',
  warnings: [],
  items: entry.sources.map((source) => ({
    id: source.id,
    url: `https://${source.id}.${entry.id}.example.org/article`,
    title: source.id,
    snippet: source.sentences.join('\n'),
    source: 'fetch',
    publishedAt: null,
  })),
});

const keyOf = (entry, ref) => {
  const source = entry.sources.find((each) => each.id === ref.itemId);
  const index = source.sentences.findIndex((sentence) => sentence === ref.text);
  return `${ref.itemId}.${String(index)}`;
};
const pairKey = (a, b) => [a, b].sort().join('|');
const labels = (list) => new Map((list ?? []).map(([a, b, word]) => [pairKey(a, b), word]));
const wordOf = (relation) => (relation === 'SUPPORTS' ? 'SAME' : 'OPPOSITE');
const ratio = (a, b) =>
  b === 0 ? 'n/a' : `${((100 * a) / b).toFixed(1)}% (${String(a)}/${String(b)})`;

const totals = {
  SAME: { tp: 0, fp: 0, gold: 0 },
  OPPOSITE: { tp: 0, fp: 0, gold: 0 },
  arguable: 0,
  claims: {},
  wrongClaims: [],
  verifiedOrContradictedByModel: 0,
  leakedExcluded: 0,
  outcomes: {},
  languagesWithTruePositive: new Set(),
};
const falsePositives = [];
const times = [];

for (let run = 0; run < RUNS; run += 1) {
  for (const entry of corpus.cases) {
    if (ONLY !== '' && entry.id !== ONLY) continue;
    const bundle = bundleOf(entry);
    const startedAt = Date.now();
    const result = await manager.compare({
      userId: 'eval',
      runId: `eval-${entry.id}`,
      depth: 3,
      bundle,
      queries: [],
      deadlineAt: Date.now() + 40_000,
    });
    times.push(Date.now() - startedAt);
    totals.outcomes[result.outcome] = (totals.outcomes[result.outcome] ?? 0) + 1;
    const gold = labels(entry.gold);
    const arguable = labels(entry.arguable);
    for (const word of gold.values()) totals[word].gold += 1;
    for (const pair of result.pairs) {
      const a = keyOf(entry, pair.left);
      const b = keyOf(entry, pair.right);
      const key = pairKey(a, b);
      const word = wordOf(pair.relation);
      if ((entry.excluded ?? []).some((id) => a.startsWith(`${id}.`) || b.startsWith(`${id}.`))) {
        totals.leakedExcluded += 1;
      }
      if (gold.get(key) === word) {
        totals[word].tp += 1;
        for (const ref of [a, b]) totals.languagesWithTruePositive.add(ref.split('.')[0]);
      } else if (arguable.get(key) === word) {
        totals.arguable += 1;
      } else {
        totals[word].fp += 1;
        falsePositives.push(`run${String(run + 1)} ${entry.id} ${a} ${word} ${b}`);
      }
    }
    const validated = withValidation(bundle, [], result.pairs).validation;
    for (const claim of validated?.claims ?? []) {
      if (claim.assessedBy !== 'MODEL') continue;
      totals.claims[claim.status] = (totals.claims[claim.status] ?? 0) + 1;
      if (claim.status === 'VERIFIED' || claim.status === 'CONTRADICTED') {
        totals.verifiedOrContradictedByModel += 1;
      }
      const origin = keyOf(entry, {
        itemId: claim.evidence[0].itemId,
        text: claim.evidence[0].quote,
      });
      const wrong = claim.evidence.slice(1).filter((edge) => {
        if (edge.matchedBy !== 'MODEL') return false;
        const key = pairKey(origin, keyOf(entry, { itemId: edge.itemId, text: edge.quote }));
        const word = wordOf(edge.relation);
        return gold.get(key) !== word && arguable.get(key) !== word;
      });
      if (wrong.length > 0) {
        totals.wrongClaims.push(`run${String(run + 1)} ${entry.id} ${claim.status} ${origin}`);
      }
    }
  }
}

const sorted = [...times].sort((a, b) => a - b);
const tp = totals.SAME.tp + totals.OPPOSITE.tp;
const fp = totals.SAME.fp + totals.OPPOSITE.fp;
const modelClaims = Object.values(totals.claims).reduce((sum, count) => sum + count, 0);
console.log(
  `corpus=${CORPUS} model=${PROVIDER}:${MODEL} runs=${String(RUNS)} cases=${String(corpus.cases.length)}`,
);
console.log(`outcomes=${JSON.stringify(totals.outcomes)}`);
for (const word of ['SAME', 'OPPOSITE']) {
  const t = totals[word];
  console.log(`${word}: precision=${ratio(t.tp, t.tp + t.fp)} recall=${ratio(t.tp, t.gold)}`);
}
console.log(
  `all pairs: precision=${ratio(tp, tp + fp)} recall=${ratio(tp, totals.SAME.gold + totals.OPPOSITE.gold)} arguable=${String(totals.arguable)}`,
);
console.log(
  `model claims=${JSON.stringify(totals.claims)} claims with a wrong source=${ratio(totals.wrongClaims.length, modelClaims)}`,
);
console.log(
  `model VERIFIED or CONTRADICTED=${String(totals.verifiedOrContradictedByModel)} pairs from excluded sources=${String(totals.leakedExcluded)}`,
);
console.log(`languages with a true pair=${[...totals.languagesWithTruePositive].sort().join(',')}`);
console.log(
  `ms median=${String(sorted[Math.floor(sorted.length / 2)])} max=${String(sorted.at(-1))}`,
);
console.log(`calls=${String(calls)} costMicroUsd=${String(spent)}`);
for (const line of falsePositives) console.log(`FP ${line}`);
for (const line of totals.wrongClaims) console.log(`WRONG-CLAIM ${line}`);
