#!/usr/bin/env node
// Dependencies only move up (rules/70, skills/upgrade-or-merge-a-dependency-pr.md).
// Compares a change with its base and FAILS when any of these goes down:
//   - a spec in any package.json (dependencies, dev, optional, peer, overrides);
//   - a GitHub Action pin, judged by its `# vX.Y.Z` comment, in a workflow or a
//     composite action (a changed pin with no comment cannot be proved, so it fails);
//   - the version a workspace's direct dependency resolves to in the lockfile,
//     including a lock that resolves below the spec its own manifest declares.
// `--lockfile` also LISTS every transitive version that went down. That list is
// reviewed by a person: npm can legitimately need an older copy for a new parent.
//
// A Dependabot branch can lower a version (it did on 2026-11-30: a grouped PR
// rewrote `@playwright/test` from ^1.65.1 to ^1.64.1), so no PR is trusted.
//
// The only way past a finding is a reviewed, expiring entry in
// tools/deps/downgrade-waivers.json (a compromised or broken release). Node
// standard library only: CI runs it before anything is installed.
//
//   node tools/deps/no-downgrade.mjs                       working tree vs origin
//   node tools/deps/no-downgrade.mjs --staged              index vs HEAD
//   node tools/deps/no-downgrade.mjs --base=<ref> --head=<ref> [--lockfile]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { GIT_MAX_BUFFER_BYTES, resolveDefaultBase, ZERO_SHA } from '../lib/git.mjs';
import { isMain, REPO_ROOT } from '../lib/repo.mjs';

export const WAIVERS_FILE = 'tools/deps/downgrade-waivers.json';

const INSTALL_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'];
const INTERNAL_SCOPE = '@claw/';
const MANIFEST = /(?:^|\/)package\.json$/u;
const LOCKFILE = /(?:^|\/)package-lock\.json$/u;
const ACTION_FILE = /^\.github\/(?:workflows\/[^/]+\.ya?ml|actions\/(?:[^/]+\/)*action\.ya?ml)$/u;
const VENDORED = /(?:^|\/)(?:node_modules|__fixtures__|fixtures)\//u;
const UNVERSIONED_SPEC = /:\/\/|^(?:file|link|workspace|git|github|portal):/u;
const VERSION = /\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?/u;
const USES = /^\s*(?:-\s*)?uses:\s*['"]?([^@\s'"#]+)@([^\s'"#]+)['"]?(?:\s*#\s*(\S+))?/u;
const FULL_SHA = /^[0-9a-f]{40}$/u;

// ------------------------------------------------------------------ versions

function splitVersion(version) {
  const dash = version.indexOf('-');
  const core = dash === -1 ? version : version.slice(0, dash);
  return {
    core: core.split('.').map(Number),
    pre: dash === -1 ? [] : version.slice(dash + 1).split('.'),
  };
}

function compareIdentifiers(left, right) {
  const numeric = /^\d+$/u;
  if (numeric.test(left) && numeric.test(right)) return Math.sign(Number(left) - Number(right));
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** Semver ordering (missing parts are zero; a prerelease sorts before its release). */
export function compareVersions(a, b) {
  const left = splitVersion(a);
  const right = splitVersion(b);
  for (let i = 0; i < Math.max(left.core.length, right.core.length); i += 1) {
    const difference = (left.core[i] ?? 0) - (right.core[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  if (left.pre.length === 0 || right.pre.length === 0) {
    return Math.sign(right.pre.length - left.pre.length);
  }
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i += 1) {
    if (left.pre[i] === undefined) return -1;
    if (right.pre[i] === undefined) return 1;
    const order = compareIdentifiers(left.pre[i], right.pre[i]);
    if (order !== 0) return order;
  }
  return 0;
}

const sorted = (versions) => [...versions].sort(compareVersions);

/**
 * `{ low, high }`: the minimum version of the lowest and of the highest `||`
 * alternative. Null when the spec names no version (`*`, a URL, `$eslint`).
 */
export function specFloors(spec) {
  const text = String(spec).trim();
  const alias = /^npm:(?:@[^/]+\/)?[^@]+@(.+)$/u.exec(text)?.[1];
  const range = alias ?? text;
  if (UNVERSIONED_SPEC.test(range) || range.startsWith('$')) return null;
  const floors = [];
  for (const alternative of range.split('||')) {
    const withoutCaps = alternative.replace(/<=?\s*v?\d[\w.-]*/gu, ' ');
    const floor = VERSION.exec(withoutCaps)?.[0];
    if (!floor) return null;
    floors.push(floor);
  }
  const ordered = sorted(floors);
  return { low: ordered[0], high: ordered.at(-1) };
}

function specWentDown(from, to) {
  const before = specFloors(from);
  if (!before) return false;
  const after = specFloors(to);
  if (!after) return true;
  return compareVersions(after.low, before.low) < 0 || compareVersions(after.high, before.high) < 0;
}

// ----------------------------------------------------------------- manifests

function flattenOverrides(node, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(node ?? {})) {
    let path = prefix ? `${prefix}>${key}` : key;
    if (key === '.') path = prefix;
    if (typeof value === 'string') out[path] = value;
    else flattenOverrides(value, path, out);
  }
  return out;
}

/** Overrides with every `$name` reference replaced by the direct spec it points to. */
function overrideSpecs(manifest) {
  const specs = flattenOverrides(manifest.overrides);
  for (const [path, spec] of Object.entries(specs)) {
    if (!spec.startsWith('$')) continue;
    const target = INSTALL_SECTIONS.map((s) => manifest[s]?.[spec.slice(1)]).find(Boolean);
    if (target) specs[path] = target;
  }
  return specs;
}

function counterpart(headManifest, section, name) {
  if (section === 'overrides') return overrideSpecs(headManifest)[name];
  const sections = INSTALL_SECTIONS.includes(section)
    ? [section, ...INSTALL_SECTIONS.filter((other) => other !== section)]
    : [section];
  return sections.map((s) => headManifest[s]?.[name]).find((spec) => spec !== undefined);
}

/** `base` and `head` map a package.json path to its parsed content. */
export function manifestDowngrades(base, head) {
  const findings = [];
  for (const [file, before] of Object.entries(base)) {
    const after = head[file];
    if (!after) continue;
    for (const section of [...INSTALL_SECTIONS, 'peerDependencies', 'overrides']) {
      const specs = section === 'overrides' ? overrideSpecs(before) : before[section];
      for (const [name, from] of Object.entries(specs ?? {})) {
        if (name.startsWith(INTERNAL_SCOPE)) continue;
        const to = counterpart(after, section, name);
        if (to === undefined || to === from || !specWentDown(from, to)) continue;
        findings.push({ name, from, to, where: `${file} ${section}` });
      }
    }
  }
  return findings;
}

// ------------------------------------------------------------------- actions

function actionPins(text) {
  const pins = new Map();
  for (const line of text.split(/\r?\n/u)) {
    const match = USES.exec(line);
    if (!match || match[1].startsWith('./') || match[1].startsWith('docker:')) continue;
    const [, reference, ref, comment] = match;
    // `owner/repo/path` shares one release line with `owner/repo`.
    const family = reference.split('/').slice(0, 2).join('/');
    const label = comment ?? (FULL_SHA.test(ref) ? '' : ref);
    const version = /^v?(\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?)$/u.exec(label)?.[1] ?? null;
    if (!pins.has(family)) pins.set(family, []);
    pins.get(family).push({ ref, version });
  }
  return pins;
}

const versionsOf = (pins) => sorted(pins.map((pin) => pin.version).filter(Boolean));

function lowerEnd(before, after, end) {
  const from = versionsOf(before).at(end);
  const to = versionsOf(after).at(end);
  if (from && to && compareVersions(to, from) < 0) return { from: `v${from}`, to: `v${to}` };
  return null;
}

function mergePins(files) {
  const all = new Map();
  for (const text of Object.values(files)) {
    for (const [family, pins] of actionPins(text)) {
      all.set(family, [...(all.get(family) ?? []), ...pins]);
    }
  }
  return all;
}

/** `base` and `head` map a workflow or composite-action path to its text. */
export function actionDowngrades(base, head) {
  const findings = [];
  const add = (name, change, where) => {
    if (change && !findings.some((f) => f.name === name && f.to === change.to)) {
      findings.push({ name, ...change, where });
    }
  };
  const everywhere = mergePins(base);
  for (const [file, text] of Object.entries(head)) {
    const local = actionPins(base[file] ?? '');
    for (const [family, pins] of actionPins(text)) {
      const before = local.get(family) ?? [];
      add(family, lowerEnd(before, pins, 0), file);
      if (pins.length >= before.length) add(family, lowerEnd(before, pins, -1), file);
      const known = everywhere.get(family) ?? [];
      // A new file, or a new job, must not bring back an older release.
      add(family, lowerEnd(known, pins, 0), file);
      const knownRefs = new Set(known.map((pin) => pin.ref));
      const unproved = pins.find((pin) => !pin.version && !knownRefs.has(pin.ref));
      if (unproved && versionsOf(known).length > 0) {
        add(
          family,
          { from: `v${versionsOf(known).at(-1)}`, to: `${unproved.ref} (no version comment)` },
          file,
        );
      }
    }
  }
  return findings;
}

// ------------------------------------------------------------------ lockfile

function parentDirectory(path) {
  const nested = path.lastIndexOf('/node_modules/');
  if (nested !== -1) return path.slice(0, nested);
  if (path.startsWith('node_modules/') || !path.includes('/')) return '';
  return path.slice(0, path.lastIndexOf('/'));
}

/** The version `name` resolves to from the package at `from` (Node resolution). */
function resolveIn(lock, from, name) {
  let directory = from;
  for (;;) {
    const candidate = `${directory ? `${directory}/` : ''}node_modules/${name}`;
    const entry = lock.packages?.[candidate];
    if (entry) {
      return entry.link ? lock.packages[entry.resolved]?.version : entry.version;
    }
    if (!directory) return undefined;
    directory = parentDirectory(directory);
  }
}

const isWorkspacePath = (path) => !path.includes('node_modules');

function requested(entry, path) {
  return {
    ...entry.dependencies,
    ...entry.optionalDependencies,
    ...entry.peerDependencies,
    ...(isWorkspacePath(path) ? entry.devDependencies : {}),
  };
}

function consumerDowngrades(base, head, include) {
  const findings = [];
  for (const [path, before] of Object.entries(base.packages ?? {})) {
    const after = head.packages?.[path];
    if (!after || before.link || !include(path)) continue;
    const wanted = requested(after, path);
    for (const name of Object.keys(requested(before, path))) {
      if (name.startsWith(INTERNAL_SCOPE) || !(name in wanted)) continue;
      const from = resolveIn(base, path, name);
      const to = resolveIn(head, path, name);
      if (from && to && compareVersions(to, from) < 0) {
        findings.push({ name, from, to, where: `package-lock.json ${path || '(root)'}` });
      }
    }
  }
  return findings;
}

/** A workspace's direct dependency that now resolves to an older version. */
export function directLockDowngrades(base, head) {
  return consumerDowngrades(base, head, isWorkspacePath);
}

/**
 * A direct dependency locked below the lowest version its manifest asks for.
 * npm accepts such a lockfile (`npm ci --dry-run` passed one on 2026-11-30) and
 * installs the older release, so a raised spec changes nothing. The manifest is
 * the authority: the lockfile's own record of a workspace can be stale too.
 */
export function lockBelowSpec(lock, manifests) {
  const findings = [];
  for (const path of Object.keys(lock.packages ?? {})) {
    if (!isWorkspacePath(path)) continue;
    const manifest = manifests[`${path ? `${path}/` : ''}package.json`] ?? {};
    for (const section of INSTALL_SECTIONS) {
      for (const [name, spec] of Object.entries(manifest[section] ?? {})) {
        const floor = name.startsWith(INTERNAL_SCOPE) ? undefined : specFloors(spec)?.low;
        const to = floor ? resolveIn(lock, path, name) : undefined;
        if (to && compareVersions(to, floor) < 0) {
          findings.push({ name, from: spec, to, where: `package-lock.json ${path || '(root)'}` });
        }
      }
    }
  }
  return findings;
}

const packageName = (path) => path.slice(path.lastIndexOf('node_modules/') + 13);

function resolvedVersions(lock) {
  const byName = new Map();
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (!path.includes('node_modules/') || entry.link || !entry.version) continue;
    const name = packageName(path);
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name).add(entry.version);
  }
  return byName;
}

/**
 * Every way a resolved version can have gone down, direct or transitive: the
 * same install path holds an older version, a package now resolves an older copy,
 * or the oldest or newest copy of a name in the tree is older than before.
 */
export function lockDowngrades(base, head) {
  const findings = consumerDowngrades(base, head, () => true);
  for (const [path, before] of Object.entries(base.packages ?? {})) {
    const to = head.packages?.[path]?.version;
    if (!path.includes('node_modules/') || before.link || !before.version || !to) continue;
    if (compareVersions(to, before.version) < 0) {
      findings.push({
        name: packageName(path),
        from: before.version,
        to,
        where: `package-lock.json ${path} (same install path)`,
      });
    }
  }
  const after = resolvedVersions(head);
  for (const [name, versions] of resolvedVersions(base)) {
    if (!after.has(name)) continue;
    const old = sorted(versions);
    const now = sorted(after.get(name));
    for (const [end, label] of [
      [0, 'oldest'],
      [-1, 'newest'],
    ]) {
      if (compareVersions(now.at(end), old.at(end)) < 0) {
        findings.push({
          name,
          from: old.at(end),
          to: now.at(end),
          where: `package-lock.json (${label} copy in the tree)`,
        });
      }
    }
  }
  return findings;
}

// ------------------------------------------------------------------- waivers

function waives(waiver, finding, today) {
  return (
    waiver.name === finding.name &&
    waiver.to === finding.to &&
    Boolean(waiver.reason?.trim()) &&
    Boolean(waiver.approvedBy?.trim()) &&
    /^\d{4}-\d{2}-\d{2}$/u.test(waiver.expires ?? '') &&
    waiver.expires >= today
  );
}

export function applyWaivers(findings, waivers, today = new Date().toISOString().slice(0, 10)) {
  const blocking = [];
  const waived = [];
  for (const finding of findings) {
    const covered = waivers.some((waiver) => waives(waiver, finding, today));
    (covered ? waived : blocking).push(finding);
  }
  return { blocking, waived };
}

// ----------------------------------------------------------------------- git

function gitIn(root) {
  // A hook exports GIT_DIR and friends; with another root they would silently
  // point every command back at the repository the hook runs in.
  const env =
    resolve(root) === resolve(REPO_ROOT)
      ? process.env
      : Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  return (args) => {
    try {
      return execFileSync('git', args, {
        cwd: root,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: GIT_MAX_BUFFER_BYTES,
      });
    } catch (error) {
      throw new Error(`git ${args.join(' ')} failed: ${String(error.stderr ?? '').trim()}`);
    }
  };
}

const lines = (text) => text.split('\n').filter(Boolean);

/** `head` is 'worktree', 'index' or a commit-ish. */
function openHead(git, root, head) {
  if (head === 'worktree') {
    return {
      commit: 'HEAD',
      changed: (base) => [
        ...lines(git(['diff', '--name-only', base])),
        ...lines(git(['ls-files', '--others', '--exclude-standard'])),
      ],
      files: () => lines(git(['ls-files', '--cached', '--others', '--exclude-standard'])),
      read: (path) =>
        existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null,
    };
  }
  const staged = head === 'index';
  const listed = lines(
    git(staged ? ['ls-files', '--cached'] : ['ls-tree', '-r', '--name-only', head]),
  );
  const present = new Set(listed);
  const object = (path) => `${staged ? '' : head}:${path}`;
  return {
    commit: staged ? 'HEAD' : head,
    changed: (base) =>
      lines(git(['diff', '--name-only', ...(staged ? ['--cached', base] : [base, head])])),
    files: () => listed,
    read: (path) => (present.has(path) ? git(['show', object(path)]) : null),
  };
}

function readSide(paths, read, parse = (text) => text) {
  const side = {};
  for (const path of paths) {
    const text = read(path);
    if (text !== null) side[path] = parse(text);
  }
  return side;
}

/** Every lockfile of the tree against the manifests that sit beside it. */
function staleLockEntries(target) {
  const files = target.files().filter((path) => !VENDORED.test(path));
  const findings = [];
  for (const lockPath of files.filter((path) => LOCKFILE.test(path))) {
    const text = target.read(lockPath);
    if (text === null) continue;
    const lock = JSON.parse(text);
    const prefix = lockPath.slice(0, -'package-lock.json'.length);
    const wanted = Object.keys(lock.packages ?? {})
      .filter(isWorkspacePath)
      .map((path) => `${prefix}${path ? `${path}/` : ''}package.json`);
    const manifests = Object.fromEntries(
      Object.entries(readSide(wanted, target.read, JSON.parse)).map(([file, json]) => [
        file.slice(prefix.length),
        json,
      ]),
    );
    findings.push(...lockBelowSpec(lock, manifests));
  }
  return findings;
}

/**
 * Judge `head` against the merge base of `base` and `head`, so a branch that is
 * only behind its base is not reported. Throws when git cannot answer: an empty
 * comparison must never read as a pass.
 */
export function checkRange({ base, head = 'worktree', root = REPO_ROOT, lockfile = false }) {
  const git = gitIn(root);
  const target = openHead(git, root, head);
  const from = git(['merge-base', base, target.commit]).trim();
  const baseFiles = lines(git(['ls-tree', '-r', '--name-only', from]));
  const inBase = new Set(baseFiles);
  const readBase = (path) => (inBase.has(path) ? git(['show', `${from}:${path}`]) : null);
  const changed = [...new Set(target.changed(from))].filter((path) => !VENDORED.test(path));

  const findings = [];
  const manifests = changed.filter((path) => MANIFEST.test(path));
  findings.push(
    ...manifestDowngrades(
      readSide(manifests, readBase, JSON.parse),
      readSide(manifests, target.read, JSON.parse),
    ),
  );

  if (changed.some((path) => ACTION_FILE.test(path))) {
    const headActions = target.files().filter((path) => ACTION_FILE.test(path));
    findings.push(
      ...actionDowngrades(
        readSide(
          baseFiles.filter((path) => ACTION_FILE.test(path)),
          readBase,
        ),
        readSide(headActions, target.read),
      ),
    );
  }

  const report = [];
  for (const path of changed.filter((entry) => LOCKFILE.test(entry))) {
    const before = readBase(path);
    const after = target.read(path);
    if (before === null || after === null) continue;
    const oldLock = JSON.parse(before);
    const newLock = JSON.parse(after);
    findings.push(...directLockDowngrades(oldLock, newLock));
    if (lockfile) report.push(...lockDowngrades(oldLock, newLock));
  }
  if (changed.some((path) => MANIFEST.test(path) || LOCKFILE.test(path))) {
    findings.push(...staleLockEntries(target));
  }

  const waiverText = target.read(WAIVERS_FILE);
  const waivers = waiverText === null ? [] : JSON.parse(waiverText).waivers;
  return { from, ...applyWaivers(findings, waivers), report };
}

export const describe = (finding) =>
  `${finding.name}: ${finding.from} -> ${finding.to}  [${finding.where}]`;

/** For the push gate: one message naming every downgrade in the pushed ranges, or null. */
export function downgradeProblem(ranges, { root = REPO_ROOT } = {}) {
  const found = new Set();
  for (const range of ranges) {
    const [base, head] = String(range).split('..');
    if (!head || head === ZERO_SHA) continue;
    for (const finding of checkRange({ root, base, head }).blocking) found.add(describe(finding));
  }
  if (found.size === 0) return null;
  return (
    `a dependency or action moved DOWN (rules/70). Keep the higher version, or record a reviewed, ` +
    `expiring waiver in ${WAIVERS_FILE}.\n  ${[...found].join('\n  ')}`
  );
}

function parseArgs(argv) {
  const value = (flag) => argv.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1);
  const staged = argv.includes('--staged');
  return {
    root: value('--root') ?? REPO_ROOT,
    base: value('--base') ?? (staged ? 'HEAD' : undefined),
    head: value('--head') ?? (staged ? 'index' : 'worktree'),
    lockfile: argv.includes('--lockfile'),
  };
}

export function main(argv, { log = console.log, error = console.error } = {}) {
  const options = parseArgs(argv);
  const base = options.base ?? resolveDefaultBase();
  const result = checkRange({ ...options, base });
  const compared = `base ${result.from.slice(0, 12)}, head ${options.head}`;
  if (options.lockfile) {
    log(`lockfile versions that went down (${compared}): ${result.report.length}`);
    for (const finding of result.report) log(`  ${describe(finding)}`);
  }
  for (const finding of result.waived) log(`waived: ${describe(finding)}`);
  if (result.blocking.length === 0) {
    log(`no dependency or action moved down (${compared})`);
    return 0;
  }
  error(`✖ ${result.blocking.length} downgrade(s) (rules/70, ${compared}):`);
  for (const finding of result.blocking) error(`  ${describe(finding)}`);
  return 1;
}

if (isMain(import.meta.url)) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (error) {
    console.error(`✖ no-downgrade: ${error.message}`);
    process.exit(1);
  }
}
