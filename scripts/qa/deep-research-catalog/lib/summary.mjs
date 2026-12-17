// Reads rows.jsonl and writes summary.json and summary.md. Only site names, verdicts, route codes and timings go in:
// no page text, no URLs of articles, nothing a site did not publish itself.
import { readFileSync, writeFileSync } from 'node:fs';

import { VERDICTS } from './verdict.mjs';

export function readRows(file) {
  try {
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null; // a half-written last line after a crash
        }
      })
      .filter((row) => row !== null);
  } catch {
    return [];
  }
}

const percentile = (sorted, p) =>
  sorted.length === 0
    ? 0
    : sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

export function buildSummary(rows, label) {
  const sites = new Map();
  for (const row of rows.filter((entry) => entry.kind === 'site')) {
    sites.set(row.site, row);
  }
  const list = [...sites.values()].sort((a, b) => (a.site < b.site ? -1 : 1));
  const verdicts = Object.fromEntries(
    VERDICTS.map((verdict) => [verdict, list.filter((row) => row.verdict === verdict).length]),
  );
  const times = list.map((row) => row.ms).sort((a, b) => a - b);
  const wallMs = rows
    .filter((row) => row.kind === 'run-end')
    .reduce((sum, row) => sum + row.wallMs, 0);
  const methods = rows.filter((row) => row.kind === 'run').at(-1)?.methods ?? {};
  const probeRows = rows.filter((row) => row.kind === 'probe');
  const mean = (values) =>
    values.length === 0 ? 0 : Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  return {
    label,
    sites: list.length,
    verdicts,
    methods,
    probeRows: probeRows.length,
    timing: {
      siteLatencyMsMean: mean(times),
      siteLatencyMsMedian: percentile(times, 50),
      siteLatencyMsP90: percentile(times, 90),
      wallMsAllRuns: wallMs,
      wallMsPerSite: list.length === 0 || wallMs === 0 ? null : Math.round(wallMs / list.length),
      pagesFetchedPerSiteMean:
        Math.round(
          (list.reduce((sum, row) => sum + (row.pagesFetched ?? 0), 0) / Math.max(1, list.length)) *
            10,
        ) / 10,
      probeRowsPerSiteMean: Math.round((probeRows.length / Math.max(1, list.length)) * 10) / 10,
    },
    results: list.map((row) => ({
      site: row.site,
      name: row.name,
      verdict: row.verdict,
      reason: row.reason,
      routes: row.routes,
      readSlots: row.readSlots,
      homeOutcome: row.homeOutcome,
      homeReason: row.homeReason,
      robotsHome: row.robotsHome,
      ms: row.ms,
    })),
  };
}

export function renderMarkdown(summary) {
  const seconds = (ms) => (ms === null ? 'n/a' : `${(ms / 1000).toFixed(1)} s`);
  const lines = [
    `# Probe summary: ${summary.label}`,
    '',
    `Sites probed: ${summary.sites}. Probe rows: ${summary.probeRows}.`,
    '',
    '## Verdicts',
    '',
    '| Verdict | Sites |',
    '| ------- | ----- |',
    ...Object.entries(summary.verdicts).map(([verdict, count]) => `| ${verdict} | ${count} |`),
    '',
    '## Methods',
    '',
    ...Object.entries(summary.methods).map(
      ([method, state]) => `- ${method}: ${state.enabled ? 'ran' : `skipped, ${state.reason}`}`,
    ),
    '',
    '## Time',
    '',
    `- One site, from start to verdict: mean ${seconds(summary.timing.siteLatencyMsMean)}, median ${seconds(summary.timing.siteLatencyMsMedian)}, 90th percentile ${seconds(summary.timing.siteLatencyMsP90)}.`,
    `- Whole run: ${seconds(summary.timing.wallMsAllRuns)}, so ${seconds(summary.timing.wallMsPerSite)} per site at the concurrency used.`,
    `- About ${summary.timing.pagesFetchedPerSiteMean} pages and ${summary.timing.probeRowsPerSiteMean} probe rows per site.`,
    '',
    '## Per site',
    '',
    '| Site | Verdict | Reason | Routes | URLs read (home, article, search) |',
    '| ---- | ------- | ------ | ------ | --------------------------------- |',
    ...summary.results.map(
      (row) =>
        `| ${row.site} | ${row.verdict} | ${row.reason ?? ''} | ${row.routes.join(', ')} | ${['home', 'article', 'search'].map((slot) => (row.readSlots[slot] ? 'yes' : 'no')).join(', ')} |`,
    ),
    '',
  ];
  return lines.join('\n');
}

export function writeSummary(dir, rows, label) {
  const summary = buildSummary(rows, label);
  writeFileSync(`${dir}/summary.json`, `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(`${dir}/summary.md`, renderMarkdown(summary));
  return summary;
}

/** Verdict-level differences between two row files. Timings and dates are ignored. */
export function compareRuns(rowsA, rowsB) {
  const pick = (rows) =>
    new Map(rows.filter((row) => row.kind === 'site').map((row) => [row.site, row]));
  const a = pick(rowsA);
  const b = pick(rowsB);
  const same = [];
  const different = [];
  for (const site of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const left = a.get(site);
    const right = b.get(site);
    const key = (row) =>
      row === undefined
        ? 'MISSING'
        : `${row.verdict}|${row.reason ?? ''}|${(row.routes ?? []).join(',')}`;
    (key(left) === key(right) ? same : different).push({
      site,
      a: left?.verdict ?? 'MISSING',
      b: right?.verdict ?? 'MISSING',
      aDetail: key(left),
      bDetail: key(right),
    });
  }
  return {
    same,
    different,
    verdictsEqual: different.filter((row) => row.a !== row.b).length === 0,
  };
}
