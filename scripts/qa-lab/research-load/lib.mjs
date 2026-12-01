// Pure parts of the research load test: bounds, per-step numbers, stop rules and
// the report. The bounds are the point: this runs on a shared development PC and
// against third-party search, so no flag can make it aggressive.
import { percentile } from '../research-eval/lib/stats.mjs';

export const LOAD_LIMITS = Object.freeze({
  maxConcurrency: 8,
  maxChatConcurrency: 4,
  maxRequestsPerStep: 40,
  maxChatRequestsPerStep: 8,
  maxSteps: 4,
});
export const ERROR_RATE_STOP = 0.3;
export const DEFAULT_MEMORY_LIMIT_MIB = 1500;
export const LOAD_TARGETS = ['search', 'fetch', 'chat'];
/** Search providers with no per-call price. A paid one is never load tested. */
export const FREE_PROVIDER_KINDS = new Set(['OLLAMA_WEB', 'SEARXNG']);

const FLAGS = {
  '--targets': 'targets',
  '--steps': 'steps',
  '--chat-steps': 'chatSteps',
  '--requests': 'requests',
  '--chat-requests': 'chatRequests',
  '--memory-limit-mib': 'memoryLimitMiB',
  '--model': 'model',
  '--out': 'out',
  '--ledger': 'ledger',
};

function wholeNumbers(raw, flag) {
  const values = String(raw)
    .split(',')
    .map((v) => Number(v.trim()));
  if (values.some((v) => !Number.isInteger(v) || v < 1))
    throw new Error(`${flag} needs positive whole numbers`);
  return values;
}

export function parseLoadArgs(argv) {
  const raw = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = FLAGS[argv[i]];
    if (!key) throw new Error(`unknown flag ${argv[i]}`);
    if (argv[i + 1] === undefined) throw new Error(`${argv[i]} needs a value`);
    raw[key] = argv[i + 1];
  }
  const targets = (raw.targets ?? LOAD_TARGETS.join(',')).split(',').map((t) => t.trim());
  if (targets.some((t) => !LOAD_TARGETS.includes(t)))
    throw new Error(`--targets must be from ${LOAD_TARGETS.join(',')}`);
  const clampSteps = (value, fallback, max) => [
    ...new Set(
      wholeNumbers(value ?? fallback, '--steps')
        .map((v) => Math.min(v, max))
        .slice(0, LOAD_LIMITS.maxSteps),
    ),
  ];
  const clampOne = (value, fallback, max) =>
    Math.min(wholeNumbers(value ?? fallback, '--requests')[0], max);
  return {
    targets,
    steps: clampSteps(raw.steps, '1,2,4', LOAD_LIMITS.maxConcurrency),
    chatSteps: clampSteps(raw.chatSteps, '1,2,3', LOAD_LIMITS.maxChatConcurrency),
    requests: clampOne(raw.requests, '16', LOAD_LIMITS.maxRequestsPerStep),
    chatRequests: clampOne(raw.chatRequests, '4', LOAD_LIMITS.maxChatRequestsPerStep),
    memoryLimitMiB: wholeNumbers(
      raw.memoryLimitMiB ?? String(DEFAULT_MEMORY_LIMIT_MIB),
      '--memory-limit-mib',
    )[0],
    model: raw.model ?? 'gpt-oss:20b',
    out: raw.out ?? null,
    ledger: raw.ledger ?? null,
  };
}

/** 429 is the product protecting itself: counted apart, never as a failure. */
export function summarizeStep(target, concurrency, samples, wallMs) {
  const succeeded = samples.filter((s) => s.ok);
  const throttled = samples.filter((s) => !s.ok && s.status === 429).length;
  const failed = samples.length - succeeded.length - throttled;
  const errors = {};
  for (const s of samples.filter((x) => !x.ok)) {
    const key = s.error ?? `HTTP ${s.status}`;
    errors[key] = (errors[key] ?? 0) + 1;
  }
  const latencies = succeeded.map((s) => s.ms);
  return {
    target,
    concurrency,
    requests: samples.length,
    ok: succeeded.length,
    failed,
    throttled,
    errorRate: samples.length === 0 ? 0 : failed / samples.length,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    maxMs: latencies.length === 0 ? null : Math.max(...latencies),
    perSecond: wallMs > 0 ? Math.round((succeeded.length / wallMs) * 100_000) / 100 : null,
    wallMs,
    errors,
  };
}

export function peakMemory(samples) {
  const peaks = {};
  for (const sample of samples) {
    for (const [name, value] of Object.entries(sample)) {
      const peak = peaks[name] ?? { memMiB: 0, cpuPct: 0 };
      peaks[name] = {
        memMiB: Math.max(peak.memMiB, value.memMiB),
        cpuPct: Math.max(peak.cpuPct, value.cpuPct),
      };
    }
  }
  return peaks;
}

/** Why the test must not go on, or null. */
export function stopReason(step, { researchContainer, memoryLimitMiB }) {
  const memory = step.memory?.[researchContainer]?.memMiB ?? 0;
  if (memory > memoryLimitMiB)
    return {
      scope: 'all',
      why: `${researchContainer} used ${memory} MiB (limit ${memoryLimitMiB})`,
    };
  if (step.errorRate > ERROR_RATE_STOP)
    return {
      scope: 'target',
      why: `${step.target} error rate ${(step.errorRate * 100).toFixed(0)}% at concurrency ${step.concurrency}`,
    };
  return null;
}

const cell = (value) => (value === null || value === undefined ? 'n/a' : String(value));

export function buildLoadReport(report) {
  const memoryCell = (step, name) =>
    step.memory?.[name] ? `${step.memory[name].memMiB} / ${step.memory[name].cpuPct}%` : 'n/a';
  return [
    `# Research load test ${report.stamp}`,
    '',
    `- git HEAD: ${report.head} (end ${report.headAtEnd})`,
    `- target: ${report.base}; search provider: ${report.provider}; chat model: ${report.model}`,
    `- paid searches caused: ${cell(report.paidSearches)}`,
    ...(report.notes ?? []).map((n) => `- ${n}`),
    '',
    `| target | concurrency | requests | ok | failed | 429 | p50 ms | p95 ms | max ms | ok/s | research peak MiB / CPU | chat peak MiB / CPU |`,
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...report.steps.map(
      (s) =>
        `| ${s.target} | ${s.concurrency} | ${s.requests} | ${s.ok} | ${s.failed} | ${s.throttled} | ${cell(s.p50Ms)} | ${cell(s.p95Ms)} | ${cell(s.maxMs)} | ${cell(s.perSecond)} | ${memoryCell(s, report.containers[0])} | ${memoryCell(s, report.containers[1])} |`,
    ),
    '',
    `- idle memory before: ${JSON.stringify(report.idleBefore)}`,
    `- idle memory after: ${JSON.stringify(report.idleAfter)}`,
    '',
    '## Errors',
    '',
    ...(report.steps.some((s) => Object.keys(s.errors).length > 0)
      ? report.steps
          .filter((s) => Object.keys(s.errors).length > 0)
          .map((s) => `- ${s.target} x${s.concurrency}: ${JSON.stringify(s.errors)}`)
      : ['none']),
    '',
  ].join('\n');
}
