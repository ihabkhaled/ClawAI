// Tunables ratchet: pure analysis. Finds numeric constants that look like
// business or operational numbers (limits, timeouts, TTLs, quotas, ...) so the
// gate can demand they become DB-backed registry settings. No git, no baseline
// file IO here: ratchet.mjs owns that. `typescript` is loaded lazily and only
// when a file survives the regex prefilter, because loading it costs ~150 ms
// and the staged-mode budget is 300 ms.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { cmp, normalizeEol } from '../lib/fact.mjs';

export const CONFIG = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));

export const SETTING_GUIDE = 'skills/convert-a-constant-to-a-setting.md';
const BOILERPLATE_REJECT = /\b(?:todo|tbd|fixme|for now)\b/iu;
const FILLER_WORDS = new Set([
  'tunable',
  'default',
  'because',
  'needed',
  'misc',
  'for',
  'now',
  'the',
  'a',
  'an',
  'is',
  'it',
  'this',
  'of',
  'to',
]);
const MIN_WHY_WORDS = 4;

// ----------------------------------------------------------------- config

const compiled = new WeakMap();

function compile(config) {
  let entry = compiled.get(config);
  if (entry) return entry;
  const alternation = [...config.tokens].sort(cmp).join('|');
  entry = {
    tokens: new Set(config.tokens),
    exempt: new Set(config.exemptTokens),
    labels: new Set(config.labelTokens),
    measures: new Set(config.measureTokens),
    units: new Set(config.unitTokens),
    categories: new Set(config.categories),
    // Permissive on purpose: a file that cannot match this has no tunable.
    prefilter: new RegExp(`(?:${alternation})[^;{}\\n]{0,80}[=:][^;]{0,160}?\\d`, 'iu'),
  };
  compiled.set(config, entry);
  return entry;
}

let tsModule = null;
function loadTypeScript() {
  tsModule ??= createRequire(import.meta.url)('typescript');
  return tsModule;
}

// ------------------------------------------------------------------ paths

/** `apps/claw-x/src/a.ts` -> `claw-x`; null when the file is outside a source root. */
export function workspaceOf(path, config = CONFIG) {
  const [root, name] = path.split('/');
  return config.sourceRoots.includes(root) && name ? name : null;
}

/** True for a production TypeScript source file the ratchet judges. */
export function isCandidatePath(path, config = CONFIG) {
  if (!path.endsWith('.ts') || workspaceOf(path, config) === null) return false;
  if (!path.includes('/src/')) return false;
  if (config.excludedSuffixes.some((suffix) => path.endsWith(suffix))) return false;
  const padded = `/${path}`;
  return !config.excludedDirectories.some((dir) => padded.includes(`/${dir}/`));
}

// ------------------------------------------------------------------- names

/** `maxRetriesMs` and `MAX_RETRIES_MS` both give MAX, RETRIES, MS. */
export function tokenize(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/gu, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/gu, '$1_$2')
    .split(/[^A-Za-z0-9]+/u)
    .filter(Boolean)
    .map((token) => token.toUpperCase());
}

/** Why a tunable-looking leaf name needs no note, or null when it does. */
export function exemptionReason(leafName, config = CONFIG) {
  const { exempt, labels, measures, units } = compile(config);
  const tokens = tokenize(leafName);
  // A label word (STATUS, CODE, TEST, ...) never hides a duration, a byte size or an item count.
  const measured = tokens.some((token) => measures.has(token));
  for (const token of tokens) {
    if (exempt.has(token) || (!measured && labels.has(token))) return `name contains ${token}`;
  }
  const per = tokens.indexOf('PER');
  if (
    per > 0 &&
    per < tokens.length - 1 &&
    units.has(tokens[per - 1]) &&
    units.has(tokens[per + 1])
  ) {
    return 'unit conversion table (X_PER_Y)';
  }
  return null;
}

function namesATunable(parts, config) {
  const { tokens } = compile(config);
  return parts.some((part) => tokenize(part).some((token) => tokens.has(token)));
}

// ------------------------------------------------------------------- notes

/** Validate one `invariant(<category>): <why>` marker. */
export function validateNote(category, why, config = CONFIG) {
  const { categories } = compile(config);
  const cleanCategory = category.trim();
  if (!categories.has(cleanCategory)) {
    return `unknown category "${cleanCategory}" (use ${[...categories].join(', ')})`;
  }
  const cleanWhy = why.replace(/\*\/\s*$/u, '').trim();
  if (BOILERPLATE_REJECT.test(cleanWhy)) return 'the reason is boilerplate (todo / tbd / for now)';
  const words = new Set(
    cleanWhy
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 2 && !FILLER_WORDS.has(word)),
  );
  if (words.size < MIN_WHY_WORDS) {
    return `the reason needs at least ${MIN_WHY_WORDS} real words saying why this number is fixed`;
  }
  return null;
}

const NOTE_PATTERN = /invariant\(([^)]*)\)\s*:?\s*(.*)/iu;

/** The note found in comment lines, or null. `ok` says whether it passes validation. */
function parseNote(commentLines, config) {
  for (let i = 0; i < commentLines.length; i += 1) {
    const match = NOTE_PATTERN.exec(commentLines[i]);
    if (!match) continue;
    // A reason may continue on the comment lines that follow the marker.
    const why = [match[2], ...commentLines.slice(i + 1)].join(' ');
    const problem = validateNote(match[1], why, config);
    const category = match[1].trim();
    const known = compile(config).categories.has(category);
    return { category, known, ok: problem === null, reason: problem, why: why.trim() };
  }
  return null;
}

const stripComment = (line) =>
  line
    .trim()
    .replace(/^\/\/+\s?/u, '')
    .replace(/^\/\*+\s?/u, '')
    .replace(/\s*\*+\/$/u, '')
    .replace(/^\*\s?/u, '');

/** Comment lines directly above `lineIndex` (no blank line between), top to bottom. */
function leadingComment(lines, lineIndex) {
  const collected = [];
  let i = lineIndex;
  while (i > 0) {
    const above = lines[i - 1].trim();
    if (above.startsWith('//')) {
      collected.unshift(stripComment(above));
      i -= 1;
    } else if (above.endsWith('*/')) {
      let top = i - 1;
      while (top > 0 && !lines[top].includes('/*')) top -= 1;
      collected.unshift(...lines.slice(top, i).map(stripComment));
      i = top;
    } else {
      break;
    }
  }
  return collected;
}

/** A line comment or one-line block comment after the code on the line a node ends on. */
function trailingComment(lines, endLineIndex, endColumn) {
  const rest = lines[endLineIndex].slice(endColumn);
  const match = /^[\s,;)]*(?:\/\/(.*)|\/\*(.*?)\*\/)/u.exec(rest);
  return match ? [(match[1] ?? match[2]).trim()] : [];
}

// ------------------------------------------------------------ constant folding

const BINARY = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '**': (a, b) => a ** b,
  '<<': (a, b) => a << b,
  '>>': (a, b) => a >> b,
  '>>>': (a, b) => (typeof a === 'bigint' ? undefined : a >>> b),
  '|': (a, b) => a | b,
  '&': (a, b) => a & b,
  '^': (a, b) => a ^ b,
};

const MATH = {
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  max: Math.max,
  min: Math.min,
  pow: Math.pow,
  round: Math.round,
  trunc: Math.trunc,
};

/** Printable normal form of a folded value; the baseline stores this. */
export function formatValue(value) {
  if (typeof value === 'bigint') return `${value}n`;
  return Object.is(value, -0) ? '0' : String(value);
}

function makeFolder(ts, sourceFile) {
  const declared = new Map();
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if ((statement.declarationList.flags & ts.NodeFlags.Const) === 0) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer) {
        declared.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  const memo = new Map();
  const busy = new Set();

  function foldName(name) {
    if (memo.has(name)) return memo.get(name);
    if (!declared.has(name) || busy.has(name)) return undefined;
    busy.add(name);
    const value = fold(declared.get(name));
    busy.delete(name);
    memo.set(name, value);
    return value;
  }

  function foldBinary(node) {
    const op = node.operatorToken.getText(sourceFile);
    const apply = BINARY[op];
    if (!apply) return undefined;
    const left = fold(node.left);
    const right = fold(node.right);
    if (left === undefined || right === undefined || typeof left !== typeof right) return undefined;
    return apply(left, right);
  }

  function foldUnary(node) {
    const operand = fold(node.operand);
    if (operand === undefined) return undefined;
    switch (node.operator) {
      case ts.SyntaxKind.MinusToken:
        return -operand;
      case ts.SyntaxKind.PlusToken:
        return typeof operand === 'bigint' ? undefined : operand;
      case ts.SyntaxKind.TildeToken:
        return ~operand;
      default:
        return undefined;
    }
  }

  function foldMath(node) {
    const callee = node.expression;
    if (
      !ts.isPropertyAccessExpression(callee) ||
      callee.expression.getText(sourceFile) !== 'Math'
    ) {
      return undefined;
    }
    const apply = MATH[callee.name.text];
    if (!apply) return undefined;
    const args = node.arguments.map(fold);
    return args.length > 0 && args.every((arg) => typeof arg === 'number')
      ? apply(...args)
      : undefined;
  }

  function fold(node) {
    try {
      if (ts.isNumericLiteral(node)) return Number(node.text.replace(/_/gu, ''));
      if (ts.isBigIntLiteral(node)) return BigInt(node.text.slice(0, -1).replace(/_/gu, ''));
      if (
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isNonNullExpression(node) ||
        ts.isTypeAssertionExpression(node) ||
        (ts.isSatisfiesExpression && ts.isSatisfiesExpression(node))
      ) {
        return fold(node.expression);
      }
      if (ts.isPrefixUnaryExpression(node)) return foldUnary(node);
      if (ts.isBinaryExpression(node)) return foldBinary(node);
      if (ts.isIdentifier(node)) return foldName(node.text);
      if (ts.isCallExpression(node)) return foldMath(node);
    } catch {
      // A division by zero or a malformed literal is simply "not a constant".
    }
    return undefined;
  }

  return (node) => {
    const value = fold(node);
    if (typeof value === 'number' && !Number.isFinite(value)) return undefined;
    return value;
  };
}

// ------------------------------------------------------------------ analysis

/** True when a quick regex says the text could hold a tunable (no TypeScript load). */
export function mayHoldTunable(text, config = CONFIG) {
  return compile(config).prefilter.test(text);
}

/**
 * Every tunable-named numeric constant in one file, exempt ones included
 * (`exempt` says why). Sorted by line. `text` may use CRLF.
 */
export function analyzeText(path, rawText, config = CONFIG) {
  if (!mayHoldTunable(rawText, config)) return [];
  const text = normalizeEol(rawText);
  const ts = loadTypeScript();
  const sourceFile = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  const lines = text.split('\n');
  const foldNode = makeFolder(ts, sourceFile);
  const found = [];

  function noteFor(anchors) {
    for (const anchor of anchors) {
      const start = sourceFile.getLineAndCharacterOfPosition(anchor.getStart(sourceFile));
      const end = sourceFile.getLineAndCharacterOfPosition(anchor.getEnd());
      const comment = [
        ...leadingComment(lines, start.line),
        ...trailingComment(lines, end.line, end.character),
      ];
      const note = parseNote(comment, config);
      if (note) return note;
    }
    return null;
  }

  function record(parts, valueNode, anchors, hitParts = parts) {
    if (!namesATunable(hitParts, config)) return;
    const value = foldNode(valueNode);
    if (value === undefined) return;
    const leaf = parts[parts.length - 1];
    const { line } = sourceFile.getLineAndCharacterOfPosition(valueNode.getStart(sourceFile));
    found.push({
      key: `${path}::${parts.join('.')}`,
      name: parts.join('.'),
      value: formatValue(value),
      line: line + 1,
      exempt: exemptionReason(leaf, config),
      note: noteFor(anchors),
    });
  }

  function unwrap(node) {
    let current = node;
    for (;;) {
      if (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isNonNullExpression(current) ||
        ts.isTypeAssertionExpression(current) ||
        (ts.isSatisfiesExpression && ts.isSatisfiesExpression(current))
      ) {
        current = current.expression;
      } else if (
        ts.isCallExpression(current) &&
        current.expression.getText(sourceFile) === 'Object.freeze' &&
        current.arguments.length === 1
      ) {
        current = current.arguments[0];
      } else {
        return current;
      }
    }
  }

  function propertyName(member) {
    const { name } = member;
    if (!name) return null;
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text.replace(/^#/u, '');
    if (ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
    return null; // computed names cannot be judged statically
  }

  // Values handed to defineSetting(...) are seeded registry defaults: never judged.
  const visitValue = (parts, valueNode, anchors, hitFrom = 0) => {
    const inner = unwrap(valueNode);
    if (ts.isObjectLiteralExpression(inner)) {
      for (const property of inner.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = propertyName(property);
        if (name === null) continue;
        visitValue([...parts, name], property.initializer, [property, ...anchors], hitFrom);
      }
      return;
    }
    record(parts, inner, anchors, parts.slice(hitFrom));
  };

  for (const statement of sourceFile.statements) {
    if (
      ts.isVariableStatement(statement) &&
      (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
    ) {
      const { declarations } = statement.declarationList;
      declarations.forEach((declaration, index) => {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) return;
        const anchors = index === 0 ? [statement] : [declaration, statement];
        visitValue([declaration.name.text], declaration.initializer, anchors);
      });
    } else if (ts.isClassDeclaration(statement) && statement.name) {
      for (const member of statement.members) {
        if (!ts.isPropertyDeclaration(member) || !member.initializer) continue;
        const modifiers = ts.getModifiers(member) ?? [];
        const constantLike = modifiers.some(
          (m) => m.kind === ts.SyntaxKind.StaticKeyword || m.kind === ts.SyntaxKind.ReadonlyKeyword,
        );
        const name = propertyName(member);
        if (!constantLike || name === null) continue;
        // The class name says nothing about the number: only the member name is judged.
        visitValue([statement.name.text, name], member.initializer, [member], 1);
      }
    }
  }

  found.sort((a, b) => a.line - b.line || cmp(a.key, b.key));
  const seen = new Map();
  for (const finding of found) {
    const count = (seen.get(finding.key) ?? 0) + 1;
    seen.set(finding.key, count);
    if (count > 1) finding.key = `${finding.key}#${count}`;
  }
  return found;
}

// ---------------------------------------------------------------- judgement

/** An exempt name needs no note, but a note it does carry must name a real category. */
const passesByName = (finding) => Boolean(finding.exempt) && finding.note?.known !== false;

/**
 * How one finding stands against a workspace baseline (`key -> value`).
 * exempt | noted | legacy | invalid-note | changed | new
 */
export function classify(finding, entries) {
  if (passesByName(finding)) return 'exempt';
  if (finding.note?.ok) return 'noted';
  const frozen = entries[finding.key];
  if (frozen === finding.value) return 'legacy';
  if (finding.note) return 'invalid-note';
  return frozen === undefined ? 'new' : 'changed';
}

/** The one-line fix every failure ends with. */
export const FIX = `convert to a registry setting: see ${SETTING_GUIDE}, or add // invariant(<category>): <why>`;

/** Human message for a failing finding. */
export function describeFailure(finding, state, entries = {}) {
  const where = `${finding.key.split('::')[0]}:${finding.line}  ${finding.name} = ${finding.value}`;
  if (state === 'changed') {
    return `${where}\n    the baseline froze ${entries[finding.key]}; a changed value must be a registry setting: ${FIX}`;
  }
  if (state === 'invalid-note') {
    return `${where}\n    invariant note rejected: ${finding.note.reason}`;
  }
  return `${where}\n    ${FIX}`;
}

/**
 * Judge findings per file. `baselineFor(path)` returns that file's workspace
 * entries. Returns counts and the failures to print.
 */
export function evaluate(filesFindings, baselineFor) {
  const counts = { exempt: 0, noted: 0, legacy: 0, failing: 0 };
  const failures = [];
  for (const { path, findings } of [...filesFindings].sort((a, b) => cmp(a.path, b.path))) {
    const entries = baselineFor(path);
    for (const finding of findings) {
      const state = classify(finding, entries);
      if (state === 'exempt' || state === 'noted' || state === 'legacy') {
        counts[state] += 1;
        continue;
      }
      counts.failing += 1;
      failures.push({ path, finding, state, message: describeFailure(finding, state, entries) });
    }
  }
  return { counts, failures };
}

/** Findings that must be frozen (not exempt, not carrying a valid note). */
export function freezable(findings) {
  return findings.filter((finding) => !passesByName(finding) && !finding.note?.ok);
}

/** Valid-note keys per category, for the "new invariants" count. */
export function noteKeys(findings) {
  return new Map(
    findings
      .filter((finding) => !finding.exempt && finding.note?.ok)
      .map((f) => [f.key, f.note.category]),
  );
}

/**
 * Baseline entries that can no longer apply: the file left the index, or the
 * staged version of the file no longer declares the constant. `liveKeys(path)`
 * returns a Set (a staged file) or null (the file is not part of this commit).
 */
export function deadTunableEntries(entries, { inIndex, liveKeys }) {
  const dead = [];
  const memo = new Map();
  for (const key of Object.keys(entries).sort(cmp)) {
    const path = key.split('::')[0];
    if (!inIndex(path)) {
      dead.push(key);
      continue;
    }
    if (!memo.has(path)) memo.set(path, liveKeys(path));
    const live = memo.get(path);
    if (live !== null && !live.has(key)) dead.push(key);
  }
  return dead;
}
