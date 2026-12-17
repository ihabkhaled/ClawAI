// Runs a list of sites, resumable. A site's rows are appended to rows.jsonl in ONE write after its verdict, so a stop
// at any moment leaves whole sites only; on the next run those sites are skipped and the rest are probed.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';

import { PoliteClient } from './http-client.mjs';
import { probeSite } from './probe-site.mjs';
import { readRows, writeSummary } from './summary.mjs';
import { m2Availability } from '../methods/m2-fetch-route.mjs';
import { loadEngines } from '../methods/m5-site-search.mjs';

export function validateSites(list) {
  if (!Array.isArray(list)) {
    throw new Error('the sites file must hold a JSON list');
  }
  const seen = new Set();
  const sites = [];
  for (const entry of list) {
    const domain = typeof entry?.domain === 'string' ? entry.domain.trim().toLowerCase() : '';
    if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{2,5})?$/u.test(domain) || seen.has(domain)) {
      continue;
    }
    seen.add(domain);
    sites.push({ ...entry, domain });
  }
  return sites;
}

export async function runProbe({
  sites,
  options,
  outDir,
  label = 'probe',
  log = () => {},
  stopSignal = { stopped: false },
  clientOptions = {},
}) {
  mkdirSync(outDir, { recursive: true });
  const rowsFile = `${outDir}/rows.jsonl`;
  const existing = options.fresh ? [] : readRows(rowsFile);
  if (options.fresh) {
    writeFileSync(rowsFile, '');
  }
  const done = new Set(existing.filter((row) => row.kind === 'site').map((row) => row.site));
  const only = options.only
    ? new Set(options.only.split(',').map((item) => item.trim().toLowerCase()))
    : null;
  let todo = sites.filter(
    (site) => (only === null || only.has(site.domain)) && !done.has(site.domain),
  );
  if (options.limit) {
    todo = todo.slice(0, options.limit);
  }

  const m2 = m2Availability(options);
  const { engines, skipped } = loadEngines(options);
  const methods = {
    M1: { enabled: true, reason: null },
    M2: m2,
    M3: { enabled: true, reason: null },
    M4: { enabled: true, reason: null },
    M5:
      engines.length > 0
        ? {
            enabled: true,
            reason: null,
            engines: engines.map((engine) => engine.name),
            skippedEngines: skipped,
          }
        : {
            enabled: false,
            reason: skipped.map((entry) => entry.reason).join('; ') || 'no engines',
          },
  };
  const started = Date.now();
  const safeOptions = { ...options };
  appendFileSync(
    rowsFile,
    `${JSON.stringify({ kind: 'run', label, at: new Date(started).toISOString(), sitesToProbe: todo.length, alreadyDone: done.size, methods, options: { ...safeOptions, fetchTokenEnv: undefined } })}\n`,
  );

  const client = new PoliteClient({ ...options, ...clientOptions });
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (!stopSignal.stopped) {
      const site = todo[next];
      next += 1;
      if (site === undefined) {
        return;
      }
      let rows;
      try {
        rows = await probeSite(site, {
          client,
          options: { ...options, ...clientOptions },
          engines,
        });
      } catch (error) {
        rows = [
          {
            kind: 'site',
            site: site.domain,
            name: site.name ?? site.domain,
            verdict: 'DEAD',
            reason: 'probe_crashed',
            routes: [],
            readSlots: {},
            ms: 0,
            probedAt: new Date().toISOString(),
            error: String(error?.message ?? error).slice(0, 200),
          },
        ];
      }
      appendFileSync(rowsFile, `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
      finished += 1;
      log(
        `[${finished}/${todo.length}] ${site.domain}: ${rows.at(-1).verdict}${rows.at(-1).reason ? ` (${rows.at(-1).reason})` : ''}`,
      );
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(options.concurrency, Math.max(1, todo.length)) }, worker),
  );
  const wallMs = Date.now() - started;
  appendFileSync(
    rowsFile,
    `${JSON.stringify({ kind: 'run-end', label, wallMs, sitesProbed: finished, stopped: stopSignal.stopped, requests: client.requestCount })}\n`,
  );
  const summary = writeSummary(outDir, readRows(rowsFile), label);
  return {
    summary,
    finished,
    remaining: todo.length - finished,
    wallMs,
    requests: client.requestCount,
  };
}
