#!/usr/bin/env node
// Measures how deep one research turn goes: per provider hits, merged hits and pages read, for 3 fixed
// queries across the 3 workflows. LOCAL / DEV STACK ONLY. It spends real search calls, so it refuses a
// production host (owner rule: no load on production).
//
//   node scripts/qa/research-depth-measure.mjs --base http://localhost:4000 [--account admin] [--depth 1]
//
// The login comes from the git-ignored .clawai-lab/qa-accounts/accounts.txt (lines `kind | plan | email | password`,
// first line whose kind matches --account, default "Admin"). The runs endpoint is admin-only. Nothing about
// the login is ever printed. Set RESEARCH_MEASURE_ACCOUNTS to read another file.

import { readFileSync } from 'node:fs';
import process from 'node:process';

const WORKFLOWS = ['SEARCH_ONLY', 'SEARCH_THEN_FETCH', 'SEARCH_AND_EXTRACT'];
// Fixed on purpose: the same three questions every time makes two runs comparable.
const QUERIES = [
  'how does the EU AI Act classify general purpose AI models',
  'postgres 17 new features compared with postgres 16',
  'best practices for rotating api keys in kubernetes',
];
const BLOCKED_HOSTS = /(^|\.)claw-ai\.co$/i;

const args = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  args.set(process.argv[index].replace(/^--/, ''), process.argv[index + 1]);
}
const base = (args.get('base') ?? '').replace(/\/+$/, '');
const account = (args.get('account') ?? 'Admin').toLowerCase();
const depth = Number(args.get('depth') ?? 1);

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!base) fail('Usage: --base <local or dev gateway url> [--account Admin] [--depth 0-5]');
const host = new URL(base).hostname;
if (BLOCKED_HOSTS.test(host))
  fail('Refusing to run against production. Use the local or dev stack.');
if (!Number.isInteger(depth) || depth < 0 || depth > 5) fail('--depth must be 0 to 5.');

function readLogin() {
  const file = process.env.RESEARCH_MEASURE_ACCOUNTS ?? '.clawai-lab/qa-accounts/accounts.txt';
  const rows = readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.trim().startsWith('#'))
    .map((line) => line.split('|').map((part) => part.trim()));
  const row = rows.find((cells) => cells.length >= 4 && cells[0].toLowerCase().startsWith(account));
  if (!row) fail('No login of that account kind in the accounts file (RESEARCH_MEASURE_ACCOUNTS).');
  return { email: row[2], password: row[3] };
}

async function call(path, init) {
  const response = await fetch(`${base}${path}`, init);
  const text = await response.text();
  if (!response.ok) fail(`${init.method} ${path} -> ${response.status}`);
  return JSON.parse(text);
}

const login = await call('/api/v1/auth/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(readLogin()),
});
const headers = {
  'content-type': 'application/json',
  authorization: `Bearer ${login.accessToken}`,
};

const totals = [];
for (const workflow of WORKFLOWS) {
  for (const query of QUERIES) {
    const started = Date.now();
    const run = await call('/api/v1/research/runs', {
      method: 'POST',
      headers,
      body: JSON.stringify({ intent: query, workflow, depth, round: 1 }),
    });
    const bundle = run.bundle ?? {};
    const items = Array.isArray(bundle.items) ? bundle.items : [];
    const perProvider = {};
    for (const item of items) {
      if (item.source !== 'search') continue;
      const kind = item.providerKind ?? 'unknown';
      perProvider[kind] = (perProvider[kind] ?? 0) + 1;
    }
    const stats = bundle.stats ?? {};
    const row = {
      workflow,
      query: query.slice(0, 40),
      perProvider,
      merged: stats.resultsFound ?? items.filter((item) => item.source === 'search').length,
      pagesRead: stats.pagesRead ?? items.filter((item) => item.source === 'fetch').length,
      queriesRun: stats.queriesRun ?? 1,
      seconds: Math.round((Date.now() - started) / 100) / 10,
    };
    totals.push(row);
    console.log(JSON.stringify(row));
  }
}

for (const workflow of WORKFLOWS) {
  const rows = totals.filter((row) => row.workflow === workflow);
  const mean = (pick) =>
    Math.round((rows.reduce((sum, row) => sum + pick(row), 0) / rows.length) * 10) / 10;
  console.log(
    `${workflow}: mean merged ${mean((row) => row.merged)}, mean pages read ${mean((row) => row.pagesRead)}, mean seconds ${mean((row) => row.seconds)}`,
  );
}
