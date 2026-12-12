// Which files slice:land may resolve on its own when a rebase conflicts, and how.
//
//   generated  fully machine-written (.ai/**, workspace AGENTS.md, the inventory snapshot, the
//              per-model routers): take origin/main's copy, then regenerate.
//   mixed      hand-written docs that carry generated `<!-- count:x -->` fragments (wiki/*,
//              context/testing-map.md, context/workspace-map.md, docs/15-ai-context/ai-context-pack.md,
//              the root AGENTS.md): a hunk is resolved only when both sides differ by fragment
//              numbers alone; any prose difference is a real conflict and stops the land.
//   union      locale dictionaries and the ADR index: keep both sides' lines.
//   lockfile   package-lock.json: never merged here.
//   other      everything else: stop.
//
// Pure functions only; the git work lives in land-rebase.mjs.

export const REGENERATE_COMMANDS = [
  ['node', 'tools/knowledge/build.mjs'],
  ['node', 'tools/audit/index.mjs'],
];

const MODEL_ROUTERS = new Set([
  'CODEX.md',
  'GEMINI.md',
  'DEEPSEEK.md',
  'GLM.md',
  'KIMI.md',
  'MISTRAL.md',
  'QWEN.md',
]);

const toPosix = (p) => p.replace(/\\/gu, '/').replace(/^\.\//u, '');

export function isLockfile(path) {
  return toPosix(path).split('/').pop() === 'package-lock.json';
}

/** Fully generated: origin/main's copy is a valid starting point and a regeneration fixes the rest. */
export function isGeneratedFile(path) {
  const p = toPosix(path);
  if (p.startsWith('.ai/local/')) return false;
  if (p.startsWith('.ai/')) return true;
  if (p === 'docs/features/ai-native-engineering-os/inventory.snapshot.json') return true;
  if (MODEL_ROUTERS.has(p)) return true;
  return p.endsWith('/AGENTS.md');
}

/** Hand-written docs that carry generated count fragments. */
export function isMixedFile(path) {
  const p = toPosix(path);
  return (
    p === 'AGENTS.md' ||
    p === 'context/testing-map.md' ||
    p === 'context/workspace-map.md' ||
    p === 'docs/15-ai-context/ai-context-pack.md' ||
    /^wiki\/[^/]+\.md$/u.test(p)
  );
}

export function isAdrIndex(path) {
  return toPosix(path) === 'docs/13-adr/adr-index.md';
}

/** Locale dictionaries (frontend i18n) and the ADR index merge by union. */
export function isUnionFile(path) {
  const p = toPosix(path);
  return isAdrIndex(p) || /(^|\/)(i18n\/)?locales\//u.test(p);
}

/** One of: lockfile | generated | mixed | union | other. */
export function classifyConflict(path) {
  if (isLockfile(path)) return 'lockfile';
  if (isGeneratedFile(path)) return 'generated';
  if (isMixedFile(path)) return 'mixed';
  if (isUnionFile(path)) return 'union';
  return 'other';
}

/** Paths a regeneration may legitimately change (generated or mixed). */
export function isDerivedPath(path) {
  return isGeneratedFile(path) || isMixedFile(path);
}

const COUNT_FRAGMENT = /(<!--\s*count:[\w-]+\s*-->)[^<]*(<!--\s*\/count\s*-->)/gu;

/** Text with every count fragment's number blanked, to compare two sides modulo regenerated totals. */
export function stripCountFragments(text) {
  return text.replace(COUNT_FRAGMENT, '$1$2');
}

const MARKER_START = /^<{7}( .*)?$/u;
const MARKER_BASE = /^\|{7}( .*)?$/u;
const MARKER_MID = /^={7}$/u;
const MARKER_END = /^>{7}( .*)?$/u;
const STRUCTURAL_LINE = /^[\s\][{}(),;]*$/u;
const ADR_ROW = /^\|\s*(\d+)\s*\|/u;

/**
 * Parse conflict-marker text into segments: { kind: 'text', lines } or
 * { kind: 'conflict', ours, theirs }. `ours` is the upstream side of a rebase (origin/main),
 * `theirs` the slice's commit. A diff3 base section is dropped. Throws on malformed markers.
 */
export function parseConflicts(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/u);
  const segments = [];
  let current = [];
  let state = 'text';
  let ours = [];
  let theirs = [];
  for (const line of lines) {
    if (state === 'text') {
      if (MARKER_START.test(line)) {
        segments.push({ kind: 'text', lines: current });
        current = [];
        ours = [];
        theirs = [];
        state = 'ours';
      } else current.push(line);
    } else if (state === 'ours') {
      if (MARKER_BASE.test(line)) state = 'base';
      else if (MARKER_MID.test(line)) state = 'theirs';
      else ours.push(line);
    } else if (state === 'base') {
      if (MARKER_MID.test(line)) state = 'theirs';
    } else if (MARKER_END.test(line)) {
      segments.push({ kind: 'conflict', ours, theirs });
      state = 'text';
    } else theirs.push(line);
  }
  if (state !== 'text') throw new Error('unterminated conflict marker');
  segments.push({ kind: 'text', lines: current });
  return { segments, eol };
}

function render({ segments, eol }, resolved) {
  const out = [];
  let ci = 0;
  for (const seg of segments) {
    if (seg.kind === 'text') out.push(...seg.lines);
    else out.push(...resolved[ci++]);
  }
  return out.join(eol);
}

/**
 * Keep both sides: upstream lines first, then the slice's. An identical significant line that
 * both sides carry is kept once; blank and bracket-only lines are never de-duplicated because
 * dropping a `},` would break the structure. When every line of the hunk is an ADR index row the
 * rows are sorted by number (stable); two different rows with one number are a collision.
 */
export function unionHunk(ours, theirs, { adrRows = false } = {}) {
  if (ours.join('\n') === theirs.join('\n')) return { lines: [...ours] };
  const seen = new Set(ours.filter((l) => !STRUCTURAL_LINE.test(l)));
  const merged = [...ours];
  for (const line of theirs) {
    if (STRUCTURAL_LINE.test(line) || !seen.has(line)) merged.push(line);
    seen.add(line);
  }
  if (!adrRows) return { lines: merged };
  const content = merged.filter((l) => l.trim() !== '');
  if (content.length === 0 || !content.every((l) => ADR_ROW.test(l))) return { lines: merged };
  const byNumber = new Map();
  for (const line of content) {
    const n = Number(ADR_ROW.exec(line)[1]);
    if (byNumber.has(n) && byNumber.get(n) !== line) {
      return { collision: `ADR number ${String(n)} appears with two different rows` };
    }
    byNumber.set(n, line);
  }
  const sorted = content
    .map((line, i) => ({ line, i, n: Number(ADR_ROW.exec(line)[1]) }))
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .map((r) => r.line);
  return { lines: sorted.filter((l, i) => i === 0 || l !== sorted[i - 1]) };
}

/** Union-merge a conflicted file's text. Returns { text } or { unresolved: reason }. */
export function resolveUnion(text, path) {
  let parsed;
  try {
    parsed = parseConflicts(text);
  } catch (error) {
    return { unresolved: error.message };
  }
  const resolved = [];
  for (const seg of parsed.segments) {
    if (seg.kind !== 'conflict') continue;
    const result = unionHunk(seg.ours, seg.theirs, { adrRows: isAdrIndex(path) });
    if (result.collision) return { unresolved: result.collision };
    resolved.push(result.lines);
  }
  return { text: render(parsed, resolved) };
}

/**
 * Resolve a hand-written doc whose only disagreement is regenerated count fragments: take the
 * upstream hunk when both sides are equal once the fragment numbers are blanked.
 */
export function resolveCountOnly(text) {
  let parsed;
  try {
    parsed = parseConflicts(text);
  } catch (error) {
    return { unresolved: error.message };
  }
  const resolved = [];
  for (const seg of parsed.segments) {
    if (seg.kind !== 'conflict') continue;
    if (stripCountFragments(seg.ours.join('\n')) !== stripCountFragments(seg.theirs.join('\n'))) {
      return { unresolved: 'differs by more than generated count fragments' };
    }
    resolved.push(seg.ours);
  }
  return { text: render(parsed, resolved) };
}
