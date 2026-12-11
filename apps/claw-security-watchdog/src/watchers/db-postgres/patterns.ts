import type { WatchdogEvent } from '../../shared/event-bus';

type WatchdogSeverity = WatchdogEvent['severity'];

/**
 * Query-shape patterns associated with SQL-injection-style probing.
 * Matched against `normalizedQuery` (placeholder-substituted query text),
 * never against raw row data.
 */
export interface InjectionPattern {
  name: string;
  regex: RegExp;
  severity: WatchdogSeverity;
}

export const INJECTION_PATTERNS: readonly InjectionPattern[] = [
  {
    name: 'tautology-or-1-1',
    regex: /\bor\b\s*['"]?\s*1\s*=\s*1\b/i,
    severity: 'confirmed-threat',
  },
  {
    name: 'always-true-quote',
    regex: /'\s*or\s*'[^']*'\s*=\s*'[^']*'/i,
    severity: 'confirmed-threat',
  },
  // Bounded, linear-time pattern over a normalized query string — no nested unbounded
  // quantifiers over user-controlled recursion; the linter's star-height heuristic flags the
  // adjacent `\s+` groups as a false positive.
  { name: 'union-select', regex: /\bunion\b(?:\s+all)?\s+select\b/i, severity: 'confirmed-threat' }, // eslint-disable-line security/detect-unsafe-regex
  {
    name: 'stacked-statement',
    regex: /;\s*(drop|delete|insert|update|alter|truncate|grant|revoke|create)\b/i,
    severity: 'confirmed-threat',
  },
  {
    name: 'pg-catalog-probe',
    regex: /\b(pg_catalog|pg_shadow|pg_user|pg_roles|pg_authid|information_schema)\b/i,
    severity: 'suspicious',
  },
  { name: 'comment-injection', regex: /(--|#)\s*$/, severity: 'suspicious' },
];

/** Returns the names of every injection-shaped pattern the query matches (empty if clean). */
export function matchInjectionShapedQuery(normalizedQuery: string): string[] {
  return INJECTION_PATTERNS.filter((pattern) => pattern.regex.test(normalizedQuery)).map(
    (pattern) => pattern.name,
  );
}

/** Highest severity among the matched pattern names. Defaults to 'suspicious' if none match a known mapping. */
export function severityForInjectionMatches(matchedNames: readonly string[]): WatchdogSeverity {
  const severities = matchedNames
    .map((name) => INJECTION_PATTERNS.find((pattern) => pattern.name === name)?.severity)
    .filter((severity): severity is WatchdogSeverity => Boolean(severity));
  return severities.includes('confirmed-threat')
    ? 'confirmed-threat'
    : (severities[0] ?? 'suspicious');
}

/**
 * Sensitive-looking identifier name pattern (table or column names), used
 * ONLY when row-level flagging is explicitly enabled. Matches the name
 * itself — never the value it holds.
 */
export const SENSITIVE_IDENTIFIER_PATTERN = /password|secret|token|card|ssn|iban/i;

const IDENTIFIER = /[A-Za-z_][A-Za-z0-9_]{0,62}/g;
const MAX_IDENTIFIERS = 100;
/** SQL words the pattern above would otherwise match (`DISCARD ALL` contains "card"). */
const NOT_IDENTIFIERS: ReadonlySet<string> = new Set(['discard']);

/**
 * The names a statement mentions, read from its NORMALIZED text (every literal already replaced),
 * so no row value can be among them. `pg_stat_activity` has no list of touched columns.
 */
export function identifiersIn(normalizedQuery: string): string[] {
  const found = new Set<string>();
  for (const [name] of normalizedQuery.matchAll(IDENTIFIER)) {
    if (NOT_IDENTIFIERS.has(name.toLowerCase())) continue;
    found.add(name);
    if (found.size >= MAX_IDENTIFIERS) break;
  }
  return [...found];
}

/** Returns the identifiers (table/column names) that look sensitive. */
export function matchSensitiveIdentifiers(identifiers: readonly string[]): string[] {
  return identifiers.filter((identifier) => SENSITIVE_IDENTIFIER_PATTERN.test(identifier));
}
