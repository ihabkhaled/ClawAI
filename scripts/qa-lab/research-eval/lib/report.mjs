// Metrics over result rows, the run summary, and the baseline-versus-new comparison.
import { aggregateCitations } from './citations.mjs';
import { JUDGE_DIMENSIONS } from './judge.mjs';
import { fixed, mean, percentile, ratioText } from './stats.mjs';

const REGRESSION_JUDGE_DROP = 2;

export function metricsOf(rows) {
  const scored = rows.filter((r) => r.status === 'scored');
  const decisive = scored.filter((r) => r.expect.research !== 'either');
  const researched = scored.filter((r) => r.researchRan);
  const judged = scored.filter((r) => r.judge?.valid === true);
  const share = (list, test) => (list.length === 0 ? null : list.filter(test).length / list.length);
  const judge = {};
  for (const name of Object.keys(JUDGE_DIMENSIONS))
    judge[name] = mean(judged.map((r) => r.judge[name]).filter((v) => v !== null));
  const sum = (key) => scored.reduce((total, r) => total + (Number(r[key]) || 0), 0);
  return {
    cases: rows.length,
    scored: scored.length,
    errors: rows.filter((r) => r.status === 'error').length,
    passRate: share(scored, (r) => r.pass),
    decisionAccuracy: share(decisive, (r) => r.checks.decision),
    falsePositives: scored.filter((r) => r.kind === 'false_positive').length,
    falseNegatives: scored.filter((r) => r.kind === 'false_negative').length,
    depthFit: share(
      scored.filter((r) => r.expect.minDepth !== undefined || r.expect.maxDepth !== undefined),
      (r) => r.checks.depth,
    ),
    factCheck: share(
      scored.filter((r) => (r.expect.mustMention ?? []).length > 0),
      (r) => r.checks.mentions,
    ),
    citationPresence: share(researched, (r) => r.citations >= 1),
    researched: researched.length,
    citation: aggregateCitations(scored.map((r) => r.citationCheck).filter(Boolean)),
    judged: judged.length,
    judge,
    latency: {
      p50: percentile(
        scored.map((r) => r.serverMs ?? r.latencyMs),
        50,
      ),
      p95: percentile(
        scored.map((r) => r.serverMs ?? r.latencyMs),
        95,
      ),
      researchedP50: percentile(
        researched.map((r) => r.serverMs ?? r.latencyMs),
        50,
      ),
      directP50: percentile(
        scored.filter((r) => !r.researchRan).map((r) => r.serverMs ?? r.latencyMs),
        50,
      ),
    },
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    judgeInputTokens: sum('judgeInputTokens'),
    judgeOutputTokens: sum('judgeOutputTokens'),
    paidSearches: sum('paidSearches'),
    usd: sum('usd'),
    providerFailures: countFailures(scored),
  };
}

function countFailures(rows) {
  const counts = new Map();
  for (const r of rows)
    for (const f of r.providerFailures ?? []) counts.set(f, (counts.get(f) ?? 0) + 1);
  return Object.fromEntries([...counts.entries()].sort());
}

const ms = (value) => (value === null ? 'n/a' : `${Math.round(value)} ms`);

function headline(m) {
  const c = m.citation;
  return [
    `- cases: ${m.cases} (scored ${m.scored}, errors ${m.errors}); researched ${m.researched}`,
    `- all deterministic checks passed: ${ratioText(m.passRate)}`,
    `- research decision accuracy (yes/no cases): ${ratioText(m.decisionAccuracy)} (false positives ${m.falsePositives}, false negatives ${m.falseNegatives})`,
    `- depth fit: ${ratioText(m.depthFit)}; stable facts mentioned: ${ratioText(m.factCheck)}`,
    `- researched answers with at least one [n]: ${ratioText(m.citationPresence)}`,
    `- citation markers that link to a stored source: ${ratioText(c.markerValidity)} (${c.markers} markers, ${c.dangling} dangling)`,
    `- cited URLs reachable through the product: ${ratioText(c.reachability)} (checked ${c.sourcesChecked}: ok ${c.reachable}, archive ${c.archived}, thin ${c.thin}, dead ${c.unreachable}, blocked by policy ${c.blocked}, check failed ${c.checkFailed})`,
    `- quotes: ${c.quotes} (found ${c.quotesVerified}, not found ${c.quotesNotFound}, translated ${c.quotesTranslated}, unverifiable ${c.quotesUnverifiable}); accuracy ${ratioText(c.quoteAccuracy)}`,
    `- stored snippet found on the live page (informative): ${ratioText(c.snippetSupportRate)} of ${c.snippetsMeasured}`,
    `- judge (${m.judged} graded): overall ${fixed(m.judge.overall)}/10, correctness ${fixed(m.judge.correctness)}, grounding ${fixed(m.judge.grounding)}, relevance ${fixed(m.judge.relevance)}, language ${fixed(m.judge.language)}, honesty ${fixed(m.judge.honesty)} (of 5)`,
    `- server latency: p50 ${ms(m.latency.p50)}, p95 ${ms(m.latency.p95)}; researched p50 ${ms(m.latency.researchedP50)}, not researched p50 ${ms(m.latency.directP50)}`,
    `- answer tokens in/out: ${m.inputTokens}/${m.outputTokens}; judge tokens in/out: ${m.judgeInputTokens}/${m.judgeOutputTokens}`,
    `- paid searches: ${m.paidSearches}; charged to the cap: ${m.usd.toFixed(4)} USD`,
  ];
}

function groupBy(rows, key) {
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r[key])) groups.set(r[key], []);
    groups.get(r[key]).push(r);
  }
  return [...groups.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

function groupTable(rows, key, title) {
  const lines = [
    `## ${title}`,
    '',
    `| ${key} | n | pass | decision | judge /10 | researched | p50 ms |`,
    '|---|---:|---:|---:|---:|---:|---:|',
  ];
  for (const [name, group] of groupBy(rows, key)) {
    const m = metricsOf(group);
    lines.push(
      `| ${name} | ${group.length} | ${ratioText(m.passRate)} | ${ratioText(m.decisionAccuracy)} | ${fixed(m.judge.overall, 1)} | ${m.researched} | ${m.latency.p50 === null ? '' : Math.round(m.latency.p50)} |`,
    );
  }
  return lines.join('\n');
}

const section = (title, items) => [`## ${title}`, '', ...(items.length > 0 ? items : ['none']), ''];

function failedChecks(r) {
  return Object.entries(r.checks)
    .filter(([, ok]) => !ok)
    .map(([k]) => k)
    .join(', ');
}

function citationProblems(rows) {
  const out = [];
  for (const r of rows) {
    const check = r.citationCheck;
    if (!check) continue;
    if (check.dangling.length > 0)
      out.push(`- ${r.id}: dangling markers [${check.dangling.join('][')}]`);
    for (const s of check.sources)
      if (s.status === 'UNREACHABLE' || s.status === 'BAD_URL')
        out.push(`- ${r.id}: [${s.index}] unreachable (${s.detail}) ${s.url}`);
    for (const q of check.quotes)
      if (q.status === 'NOT_FOUND')
        out.push(
          `- ${r.id}: quote not found in [${q.attributed.join('][') || 'any'}]: "${q.text}"`,
        );
  }
  return out;
}

export function buildSummary(rows, meta) {
  const scored = rows.filter((r) => r.status === 'scored');
  const metrics = metricsOf(rows);
  const lines = [
    `# Research eval ${meta.stamp}`,
    '',
    `- answering model: ${meta.model}; judge model: ${meta.judgeModel ?? 'none'}`,
    `- sample: ${meta.sample}`,
    `- git HEAD at start: ${meta.head}; at end: ${meta.headAtEnd ?? 'n/a'}`,
    ...(meta.environment ?? []).map((line) => `- ${line}`),
    ...headline(metrics),
    '',
    '## Search provider failures seen in runs',
    '',
    ...(Object.keys(metrics.providerFailures).length > 0
      ? Object.entries(metrics.providerFailures).map(([k, v]) => `- ${k}: ${v} cases`)
      : ['none']),
    '',
    groupTable(scored, 'lang', 'Per language'),
    '',
    groupTable(scored, 'category', 'Per category'),
    '',
    ...section(
      'False positives',
      scored
        .filter((r) => r.kind === 'false_positive')
        .map((r) => `- ${r.id} (depth ${r.depth}, sources ${r.sources})`),
    ),
    ...section(
      'False negatives',
      scored.filter((r) => r.kind === 'false_negative').map((r) => `- ${r.id}`),
    ),
    ...section(
      'Other failed checks',
      scored.filter((r) => !r.pass && !r.kind).map((r) => `- ${r.id}: ${failedChecks(r)}`),
    ),
    ...section('Citation problems', citationProblems(scored)),
    ...section(
      'Lowest judge scores',
      scored
        .filter((r) => r.judge?.valid === true && r.judge.overall <= 5)
        .sort((a, b) => a.judge.overall - b.judge.overall)
        .map((r) => `- ${r.id}: ${r.judge.overall}/10: ${r.judge.reason.replace(/\s+/g, ' ')}`),
    ),
    ...section(
      'Errors (not scored)',
      rows.filter((r) => r.status === 'error').map((r) => `- ${r.id}: ${r.error}`),
    ),
  ];
  return lines.join('\n');
}

const COMPARED = [
  ['pass rate', (m) => m.passRate, 'ratio', 1],
  ['decision accuracy', (m) => m.decisionAccuracy, 'ratio', 1],
  ['false positives', (m) => m.falsePositives, 'count', -1],
  ['false negatives', (m) => m.falseNegatives, 'count', -1],
  ['depth fit', (m) => m.depthFit, 'ratio', 1],
  ['stable facts', (m) => m.factCheck, 'ratio', 1],
  ['citation presence', (m) => m.citationPresence, 'ratio', 1],
  ['marker validity', (m) => m.citation.markerValidity, 'ratio', 1],
  ['URL reachability', (m) => m.citation.reachability, 'ratio', 1],
  ['quote accuracy', (m) => m.citation.quoteAccuracy, 'ratio', 1],
  ['judge overall /10', (m) => m.judge.overall, 'score', 1],
  ['judge grounding /5', (m) => m.judge.grounding, 'score', 1],
  ['judge language /5', (m) => m.judge.language, 'score', 1],
  ['latency p50 ms', (m) => m.latency.p50, 'ms', -1],
  ['latency p95 ms', (m) => m.latency.p95, 'ms', -1],
  ['paid searches', (m) => m.paidSearches, 'count', -1],
  ['spend USD', (m) => m.usd, 'usd', -1],
];

function show(value, kind) {
  if (value === null) return 'n/a';
  if (kind === 'ratio') return ratioText(value);
  if (kind === 'usd') return value.toFixed(4);
  if (kind === 'score') return value.toFixed(2);
  return String(Math.round(value));
}

function delta(before, after, kind, direction) {
  if (before === null || after === null) return { text: 'n/a', verdict: '' };
  const change = after - before;
  const scaled = kind === 'ratio' ? change * 100 : change;
  const digits = kind === 'usd' ? 4 : kind === 'score' ? 2 : kind === 'ratio' ? 1 : 0;
  const text = `${scaled > 0 ? '+' : ''}${scaled.toFixed(digits)}${kind === 'ratio' ? ' pt' : ''}`;
  const verdict = Math.abs(change) < 1e-9 ? 'same' : change * direction > 0 ? 'better' : 'worse';
  return { text, verdict };
}

/** Latest row per case id: a resumed run appends retries after the first attempt. */
export function latestById(rows) {
  const byId = new Map();
  for (const r of rows) byId.set(r.id, r);
  return byId;
}

export function compareRuns(baselineRows, candidateRows) {
  const before = latestById(baselineRows);
  const after = latestById(candidateRows);
  // Only cases BOTH runs scored: an error or a missing case must not move a metric.
  const ids = [...before.keys()].filter(
    (id) => before.get(id).status === 'scored' && after.get(id)?.status === 'scored',
  );
  const left = ids.map((id) => before.get(id));
  const right = ids.map((id) => after.get(id));
  const mLeft = metricsOf(left);
  const mRight = metricsOf(right);
  const metrics = COMPARED.map(([name, read, kind, direction]) => {
    // Nothing paired means nothing measured, not "zero in both".
    const baselineValue = ids.length === 0 ? null : read(mLeft);
    const candidateValue = ids.length === 0 ? null : read(mRight);
    return {
      name,
      kind,
      baseline: baselineValue,
      candidate: candidateValue,
      ...delta(baselineValue, candidateValue, kind, direction),
    };
  });
  const broke = ids.filter((id) => before.get(id).pass && !after.get(id).pass);
  const fixedIds = ids.filter((id) => !before.get(id).pass && after.get(id).pass);
  const judgeDrops = ids.filter((id) => {
    const a = before.get(id).judge;
    const b = after.get(id).judge;
    return a?.valid && b?.valid && a.overall - b.overall >= REGRESSION_JUDGE_DROP;
  });
  return {
    paired: ids.length,
    onlyBaseline: [...before.keys()].filter((id) => !ids.includes(id)),
    onlyCandidate: [...after.keys()].filter((id) => !ids.includes(id)),
    metrics,
    broke,
    fixed: fixedIds,
    judgeDrops,
    left,
    right,
  };
}

export function buildComparison(baselineRows, candidateRows, meta) {
  const result = compareRuns(baselineRows, candidateRows);
  const byGroup = (key) => {
    const lines = [
      `| ${key} | n | pass before | pass after | judge before | judge after |`,
      '|---|---:|---:|---:|---:|---:|',
    ];
    for (const [name, group] of groupBy(result.left, key)) {
      const ids = new Set(group.map((r) => r.id));
      const a = metricsOf(group);
      const b = metricsOf(result.right.filter((r) => ids.has(r.id)));
      lines.push(
        `| ${name} | ${group.length} | ${ratioText(a.passRate)} | ${ratioText(b.passRate)} | ${fixed(a.judge.overall, 1)} | ${fixed(b.judge.overall, 1)} |`,
      );
    }
    return lines.join('\n');
  };
  const markdown = [
    '# Research eval comparison',
    '',
    `- baseline: ${meta.baseline}`,
    `- candidate: ${meta.candidate}`,
    `- cases scored in both: ${result.paired} (only in baseline: ${result.onlyBaseline.length}, only in candidate: ${result.onlyCandidate.length})`,
    ...(meta.warnings ?? []).map((w) => `- WARNING: ${w}`),
    '',
    '| metric | baseline | candidate | change | verdict |',
    '|---|---:|---:|---:|---|',
    ...result.metrics.map(
      (m) =>
        `| ${m.name} | ${show(m.baseline, m.kind)} | ${show(m.candidate, m.kind)} | ${m.text} | ${m.verdict} |`,
    ),
    '',
    ...section(
      'Passed before, fails now',
      result.broke.map((id) => `- ${id}`),
    ),
    ...section(
      'Failed before, passes now',
      result.fixed.map((id) => `- ${id}`),
    ),
    ...section(
      `Judge dropped by ${REGRESSION_JUDGE_DROP} or more`,
      result.judgeDrops.map((id) => `- ${id}`),
    ),
    '## Per category',
    '',
    byGroup('category'),
    '',
    '## Per language',
    '',
    byGroup('lang'),
    '',
    'Small samples are noisy: one case moves a 40-case rate by 2.5 points.',
    '',
  ].join('\n');
  return { markdown, result };
}

/** Runs that differ in what was measured must say so, or the delta misleads. */
export function comparabilityWarnings(left, right) {
  const warnings = [];
  for (const key of ['model', 'judgeModel']) {
    if (left?.[key] !== right?.[key])
      warnings.push(`${key} differs: ${left?.[key] ?? 'none'} vs ${right?.[key] ?? 'none'}`);
  }
  const l = new Set(left?.caseIds ?? []);
  const shared = (right?.caseIds ?? []).filter((id) => l.has(id)).length;
  if (shared !== l.size || shared !== (right?.caseIds ?? []).length)
    warnings.push(
      `samples differ (${l.size} vs ${(right?.caseIds ?? []).length}, shared ${shared})`,
    );
  return warnings;
}
