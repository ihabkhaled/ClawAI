import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';
import {
  DEFAULT_MODEL_SITES,
  SHUTDOWN_KINDS,
  SHUTDOWN_WARNING_DAYS,
  VENDOR_SHUTDOWNS,
  VENDOR_SHUTDOWN_WAIVERS,
} from '../lib/vendor-shutdowns.constants.mjs';

// A model that a default still names must not close within SHUTDOWN_WARNING_DAYS (or be closed already).
// A failure lists the file, the model, the date and the days left. Fix it by changing the default; only if
// that is impossible, add a dated waiver with a reason to VENDOR_SHUTDOWN_WAIVERS. Runbook:
// docs/11-runbooks/vendor-shutdowns.md.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;
const DAY_MS = 86_400_000;

const toDay = (iso) => Date.parse(`${iso}T00:00:00Z`);
const todayIso = () => new Date().toISOString().slice(0, 10);

const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

const stringsIn = (block) => [...block.matchAll(/(['"`])([^'"`\r\n]+)\1/gu)].map((m) => m[2]);

export function readDefaultModels(site, source) {
  const text = stripComments(source);
  const found = [];
  for (const start of text.matchAll(new RegExp(site.anchor, 'gu'))) {
    const rest = text.slice(start.index);
    const end = rest.search(
      site.end === undefined ? /;[ \t]*(?:\r?\n|$)/u : new RegExp(site.end, 'u'),
    );
    const block = end === -1 ? rest : rest.slice(0, end);
    found.push(...stringsIn(block));
  }
  return found;
}

const matches = (entry, modelId) =>
  entry.match === 'prefix' ? modelId.startsWith(entry.id) : modelId === entry.id;

export function findClosingDefaults({ sites, entries, waivers, today, warningDays, read }) {
  const failures = [];
  const limit = toDay(today) + warningDays * DAY_MS;
  for (const site of sites) {
    const models = new Set(readDefaultModels(site, read(site.file)));
    for (const modelId of models) {
      for (const entry of entries) {
        if (entry.kind === 'price' || !matches(entry, modelId)) continue;
        const closes = toDay(entry.closes);
        if (closes > limit) continue;
        const waived = waivers.some(
          (w) => w.id === modelId && w.file === site.file && toDay(w.until) >= toDay(today),
        );
        if (waived) continue;
        failures.push({
          file: site.file,
          modelId,
          closes: entry.closes,
          kind: entry.kind,
          daysLeft: Math.round((closes - toDay(today)) / DAY_MS),
          replacement: entry.replacement ?? 'none named',
        });
      }
    }
  }
  return failures;
}

const describe = (f) =>
  `${f.file}: default "${f.modelId}" ${f.kind === 'reroute' ? 'is rerouted' : 'closes'} ${f.closes} ` +
  `(${f.daysLeft < 0 ? `${-f.daysLeft} days ago` : `in ${f.daysLeft} days`}), replacement: ${f.replacement}`;

const readRepoFile = (file) => readFileSync(repoPath(file), 'utf8');

test('the shutdown list is well formed', () => {
  const seen = new Set();
  for (const entry of VENDOR_SHUTDOWNS) {
    assert.match(entry.closes, ISO_DATE, `${entry.id}: date`);
    assert.ok(!Number.isNaN(toDay(entry.closes)), `${entry.id}: real date`);
    assert.ok(SHUTDOWN_KINDS.includes(entry.kind), `${entry.id}: kind`);
    assert.ok(['exact', 'prefix'].includes(entry.match), `${entry.id}: match`);
    assert.ok(
      entry.vendor && entry.id && entry.source?.startsWith('https://'),
      `${entry.id}: fields`,
    );
    const key = `${entry.id}|${entry.kind}`;
    assert.ok(!seen.has(key), `${entry.id}: listed twice`);
    seen.add(key);
  }
  for (const waiver of VENDOR_SHUTDOWN_WAIVERS) {
    assert.match(waiver.until, ISO_DATE, `waiver ${waiver.id}: date`);
    assert.ok(waiver.reason && waiver.file && waiver.id, `waiver ${waiver.id}: fields`);
  }
});

test('every default site still exists and names at least one model', () => {
  for (const site of DEFAULT_MODEL_SITES) {
    assert.ok(existsSync(repoPath(site.file)), `${site.file} moved: update DEFAULT_MODEL_SITES`);
    const models = readDefaultModels(site, readRepoFile(site.file));
    assert.ok(
      models.length > 0,
      `${site.file}: anchor ${site.anchor} found no model; update DEFAULT_MODEL_SITES`,
    );
  }
});

test('a registry setting default is read up to its closing "})," and nothing after it', () => {
  const source = [
    'export const SETTINGS = {',
    "  first: defineSetting({ key: 'a.model', type: SettingType.ModelId, default: 'old-model', description: 'x' }),",
    "  second: defineSetting({ key: 'a.other', default: 'new-model' }),",
    '};',
  ].join('\n');
  const site = { file: 'a.ts', anchor: "key: 'a\\.model'", end: '\\}\\),' };
  const found = readDefaultModels(site, source);
  assert.ok(found.includes('old-model'));
  assert.ok(!found.includes('new-model'));
  // The real list flags the id a registry default used to name (rerouted by Google since 2026-12-01).
  const stale =
    "key: 'file.stt.hardLanguageModel', default: 'gemini-2.5-flash', description: 'x' }),";
  const failures = findClosingDefaults({
    sites: [{ file: 'f.ts', anchor: "key: 'file\\.stt\\.hardLanguageModel'", end: '\\}\\),' }],
    entries: VENDOR_SHUTDOWNS,
    waivers: [],
    today: '2026-12-24',
    warningDays: 30,
    read: () => stale,
  });
  assert.deepEqual(
    failures.map((f) => f.modelId),
    ['gemini-2.5-flash'],
  );
});

test('the check catches a default that closes inside the warning window (synthetic)', () => {
  const read = () =>
    "export const IMAGE_MODEL_X = 'old-model';\nexport const OTHER = 'new-model';\n";
  const sites = [{ file: 'a.ts', anchor: 'export const IMAGE_MODEL_[A-Z0-9_]+\\s*=' }];
  const run = (today, closes, waivers = []) =>
    findClosingDefaults({
      sites,
      entries: [{ id: 'old-model', match: 'exact', closes, kind: 'shutdown' }],
      waivers,
      today,
      warningDays: 30,
      read,
    });
  assert.equal(run('2026-12-01', '2026-12-31').length, 1);
  assert.equal(run('2026-12-01', '2027-01-01').length, 0);
  assert.equal(run('2026-12-01', '2026-11-01').length, 1);
  assert.equal(
    run('2026-12-01', '2026-12-10', [{ id: 'old-model', file: 'a.ts', until: '2026-12-05' }])
      .length,
    0,
  );
  assert.equal(
    run('2026-12-06', '2026-12-10', [{ id: 'old-model', file: 'a.ts', until: '2026-12-05' }])
      .length,
    1,
  );
  assert.equal(
    findClosingDefaults({
      sites,
      entries: [{ id: 'new-model', match: 'exact', closes: '2026-12-02', kind: 'shutdown' }],
      waivers: [],
      today: '2026-12-01',
      warningDays: 30,
      read,
    }).length,
    0,
  );
});

test(`no default model closes within ${SHUTDOWN_WARNING_DAYS} days or is closed already`, () => {
  const failures = findClosingDefaults({
    sites: DEFAULT_MODEL_SITES,
    entries: VENDOR_SHUTDOWNS,
    waivers: VENDOR_SHUTDOWN_WAIVERS,
    today: todayIso(),
    warningDays: SHUTDOWN_WARNING_DAYS,
    read: readRepoFile,
  });
  assert.deepEqual(
    failures.map(describe),
    [],
    `${failures.length} default(s) fail today (${todayIso()}). Change the default, or add a dated waiver.`,
  );
});
