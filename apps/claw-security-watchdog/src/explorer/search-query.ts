import { HttpError } from '../alerting/http/http-error';
import { escapeRegex } from './regex-safety';

export const MAX_SEARCH_TERMS = 10;
const SEARCH_FIELDS = [
  'source',
  'ip',
  'kind',
  'domain',
  'severity',
  'verdict',
  'status',
  'outcome',
] as const;
export type SearchField = (typeof SEARCH_FIELDS)[number];

export interface SearchTerm {
  /** `null` = free text. */
  field: SearchField | null;
  value: string;
  /** The term as typed (without the leading `-`): used when a dataset does not have the field. */
  raw: string;
  negated: boolean;
}

/** Where one `field:value` looks. `exact` = the whole value must match (enum-like fields). */
export interface FieldTarget {
  paths: readonly string[];
  exact: boolean;
}

export interface SearchSchema {
  text: readonly string[];
  fields: Partial<Record<SearchField, FieldTarget>>;
}

const isSpace = (char: string): boolean => char.trim() === '';

function readUntil(text: string, start: number, stop: (char: string) => boolean): number {
  let index = start;
  while (index < text.length && !stop(text.charAt(index))) index += 1;
  return index;
}

/** A quoted phrase (to the closing quote, or to the end) or a bare word. */
function readValue(text: string, start: number): { value: string; end: number } {
  if (text.charAt(start) === '"') {
    const close = readUntil(text, start + 1, (char) => char === '"');
    return { value: text.slice(start + 1, close), end: close + 1 };
  }
  const end = readUntil(text, start, isSpace);
  return { value: text.slice(start, end), end };
}

function readTerm(text: string, start: number): { term: SearchTerm; end: number } {
  const negated = text.charAt(start) === '-' && !isSpace(text.charAt(start + 1));
  const from = negated ? start + 1 : start;
  const nameEnd = readUntil(text, from, (char) => char === ':' || char === '"' || isSpace(char));
  const name = text.slice(from, nameEnd).toLowerCase();
  const field = SEARCH_FIELDS.find((candidate) => candidate === name);
  if (field !== undefined && text.charAt(nameEnd) === ':') {
    const { value, end } = readValue(text, nameEnd + 1);
    if (value !== '') {
      return { term: { field, value, raw: text.slice(from, end), negated }, end };
    }
  }
  const { value, end } = readValue(text, from);
  return { term: { field: null, value, raw: value, negated }, end };
}

/** Space-separated terms (AND), `"quoted phrase"`, `field:value`, `-negation`. Linear, never a regex of user text. */
export function parseSearchTerms(text: string | null): SearchTerm[] {
  const terms: SearchTerm[] = [];
  if (text === null) return terms;
  let index = 0;
  while (index < text.length) {
    if (isSpace(text.charAt(index))) {
      index += 1;
      continue;
    }
    const { term, end } = readTerm(text, index);
    index = end;
    if (term.value === '') continue;
    terms.push(term);
    if (terms.length > MAX_SEARCH_TERMS) {
      throw new HttpError(400, 'INVALID_QUERY', `q accepts at most ${MAX_SEARCH_TERMS} terms`);
    }
  }
  return terms;
}

function targetOf(term: SearchTerm, schema: SearchSchema): FieldTarget | undefined {
  return term.field === null ? undefined : schema.fields[term.field];
}

/** True when any path the term reads is one of `paths` (used to split stored from computed clauses). */
export function termReads(
  term: SearchTerm,
  schema: SearchSchema,
  paths: readonly string[],
): boolean {
  const target = targetOf(term, schema);
  return (target?.paths ?? schema.text).some((path) => paths.includes(path));
}

/** One term as a Mongo clause: user text is only ever an escaped, literal `$regex` value. */
export function buildTermClause(
  term: SearchTerm,
  schema: SearchSchema,
  extra: readonly Record<string, unknown>[] = [],
): Record<string, unknown> {
  const target = targetOf(term, schema);
  const literal = escapeRegex(target === undefined ? term.raw : term.value);
  const match = { $regex: target?.exact === true ? `^${literal}$` : literal, $options: 'i' };
  const alternatives: Record<string, unknown>[] = (target?.paths ?? schema.text).map((path) =>
    Object.fromEntries([[path, match]]),
  );
  if (term.negated) return { $nor: alternatives };
  return { $or: [...alternatives, ...extra] };
}

export function buildSearchClauses(
  text: string | null,
  schema: SearchSchema,
): Record<string, unknown>[] {
  return parseSearchTerms(text).map((term) => buildTermClause(term, schema));
}
