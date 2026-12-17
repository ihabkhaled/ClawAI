#!/usr/bin/env node
// Sends the probe tool's results (rows.jsonl from scripts/qa/deep-research-catalog/probe.mjs) to the product's admin API,
// which saves each site's verdict, route, feed and one probe row per URL and method on the source catalogue.
//   node scripts/qa/deep-research-catalog-import.mjs --rows <rows.jsonl> --vantage dev|prod --api <base address> --token-env <ENV NAME> [--run-id x] [--batch 200] [--dry-run]
// The admin token is read from the environment variable NAMED by --token-env. It is never printed or written. The upload is a
// JSON body made of verdicts, routes and numbers (no page text); a domain the catalogue does not know is reported and skipped.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROUTE_OF_CLASS = { LIVE: 'LIVE', API: 'API', FEED: 'FEED' };
const CLASS_ORDER = ['LIVE', 'API', 'FEED'];
const SITE_VERDICTS = new Set([
  'READ_LIVE',
  'READ_FEED',
  'READ_API',
  'READ_VENDOR',
  'METADATA_ONLY',
  'ARCHIVED',
  'SNIPPET_ONLY',
  'BLOCKED',
  'DEAD',
]);
const CLASS_VERDICT = { LIVE: 'READ_LIVE', API: 'READ_API', FEED: 'READ_FEED' };
const MAX_PROBES_PER_SITE = 60;
const MAX_REASON = 300;
const MAX_URL = 2048;
const FEED_HINT = /rss|atom|feed|sitemap/iu;

/** One probe row of the tool to one catalogue probe verdict, or null for a row that says nothing about the site. */
export function probeVerdictOf(row) {
  if (row.outcome === 'SKIPPED') {
    return null;
  }
  if (row.outcome === 'READ' && CLASS_VERDICT[row.class] !== undefined) {
    return CLASS_VERDICT[row.class];
  }
  if (row.outcome === 'ARCHIVED') {
    return 'ARCHIVED';
  }
  if (row.method === 'M5' && row.snippet === true) {
    return 'SNIPPET_ONLY';
  }
  if (row.outcome === 'THIN') {
    return 'METADATA_ONLY';
  }
  if (row.outcome === 'BLOCKED' || row.outcome === 'ROBOTS') {
    return 'BLOCKED';
  }
  return 'DEAD';
}

/** The read route of a site: the best class that really read something (live, then API, then feed). */
export function routeOfSite(probeRows, verdict) {
  if (verdict === 'ARCHIVED') {
    return 'ARCHIVE';
  }
  if (verdict === 'SNIPPET_ONLY') {
    return 'SNIPPET';
  }
  for (const cls of CLASS_ORDER) {
    if (probeRows.some((row) => row.class === cls && (row.reads ?? []).length > 0)) {
      return ROUTE_OF_CLASS[cls];
    }
  }
  return null;
}

function feedOf(probeRows) {
  const hit = probeRows.find(
    (row) =>
      row.class === 'FEED' &&
      (row.reads ?? []).length > 0 &&
      typeof row.url === 'string' &&
      FEED_HINT.test(`${row.route ?? ''} ${row.what ?? ''}`),
  );
  return hit !== undefined && /^https?:\/\//u.test(hit.url) && hit.url.length <= MAX_URL
    ? hit.url
    : null;
}

function cleanReason(value) {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, MAX_REASON) : null;
}

/** rows.jsonl text to the body of the import call. Only verdicts, routes, statuses and numbers are carried over. */
export function buildImport(jsonl, { vantage, runId }) {
  const bySite = new Map();
  const probes = new Map();
  for (const line of jsonl.split(/\r?\n/u)) {
    if (line.trim() === '') {
      continue;
    }
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.kind === 'site' && typeof row.site === 'string' && SITE_VERDICTS.has(row.verdict)) {
      bySite.set(row.site, row);
    } else if (row.kind === 'probe' && typeof row.site === 'string') {
      probes.set(row.site, [...(probes.get(row.site) ?? []), row]);
    }
  }
  const sites = [...bySite.values()].map((site) => {
    const rows = probes.get(site.site) ?? [];
    const route = routeOfSite(rows, site.verdict);
    const feedUrl = feedOf(rows);
    return {
      domain: site.site.split(':')[0],
      verdict: site.verdict,
      ...(route === null ? {} : { route }),
      ...(feedUrl === null ? {} : { feedUrl }),
      ...(typeof site.probedAt === 'string' ? { probedAt: site.probedAt } : {}),
      probes: rows
        .map((row) => ({ row, verdict: probeVerdictOf(row) }))
        .filter(
          ({ row, verdict }) =>
            verdict !== null && typeof row.url === 'string' && row.url.length <= MAX_URL,
        )
        .slice(0, MAX_PROBES_PER_SITE)
        .map(({ row, verdict }) => ({
          url: row.url,
          method: String(row.method ?? 'M1').slice(0, 16),
          verdict,
          ...(Number.isInteger(row.httpStatus) ? { httpStatus: row.httpStatus } : {}),
          ...(Number.isInteger(row.textChars) ? { textChars: row.textChars } : {}),
          ...(Number.isInteger(row.ms) ? { latencyMs: row.ms } : {}),
          reason: cleanReason(row.reason),
        })),
    };
  });
  return { runId, vantage, sites };
}

/** The body cut into calls of at most `size` sites (the API takes 500). */
export function batchesOf(body, size) {
  const calls = [];
  for (let at = 0; at < body.sites.length; at += size) {
    calls.push({ ...body, sites: body.sites.slice(at, at + size) });
  }
  return calls;
}

function args(argv) {
  const out = {};
  for (let at = 0; at < argv.length; at += 1) {
    const key = argv[at];
    if (key === '--dry-run') {
      out.dryRun = true;
    } else if (key.startsWith('--')) {
      out[key.slice(2)] = argv[at + 1];
      at += 1;
    }
  }
  return out;
}

async function main() {
  const options = args(process.argv.slice(2));
  const { rows, vantage, api, 'token-env': tokenEnv } = options;
  if (!rows || !['dev', 'prod'].includes(vantage) || (!options.dryRun && (!api || !tokenEnv))) {
    process.stderr.write(
      'usage: node scripts/qa/deep-research-catalog-import.mjs --rows <rows.jsonl> --vantage dev|prod --api <base address> --token-env <ENV NAME> [--run-id x] [--batch 200] [--dry-run]\n',
    );
    process.exit(2);
  }
  const runId = options['run-id'] ?? `import-${new Date().toISOString().slice(0, 10)}`;
  const body = buildImport(readFileSync(rows, 'utf8'), { vantage, runId });
  const calls = batchesOf(body, Math.min(Number(options.batch ?? 200), 500));
  if (options.dryRun) {
    process.stdout.write(
      `${body.sites.length} sites in ${calls.length} call(s); nothing sent (dry run)\n`,
    );
    return;
  }
  const token = process.env[tokenEnv];
  if (!token) {
    process.stderr.write(`environment variable ${tokenEnv} is empty\n`);
    process.exit(2);
  }
  const totals = { received: 0, updated: 0, unknown: 0 };
  for (const call of calls) {
    const answer = await fetch(`${api.replace(/\/$/u, '')}/research/catalog/sources/import`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(call),
    });
    if (!answer.ok) {
      process.stderr.write(`import refused: HTTP ${answer.status}\n`);
      process.exit(1);
    }
    const summary = await answer.json();
    totals.received += summary.received;
    totals.updated += summary.updated;
    totals.unknown += summary.unknownDomains.length;
  }
  process.stdout.write(
    `imported: received=${totals.received} updated=${totals.updated} unknownDomains=${totals.unknown}\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
