import {
  ACTOR_INPUT_MAX_ARRAY_ITEMS,
  ACTOR_INPUT_MAX_DEPTH,
  ACTOR_INPUT_MAX_KEYS,
  ACTOR_INPUT_MAX_STRING_CHARS,
  ACTOR_PLACEHOLDER_LIMIT,
  ACTOR_PLACEHOLDER_QUERY,
} from '../constants/vendor-read.constants';
import { findCredentialKey } from './credential-key.utility';

/** What may sit in an actor input: JSON scalars, arrays and plain objects, nothing else. */
type InputNode = string | number | boolean | null | InputNode[] | { [key: string]: InputNode };

/**
 * Why an actor input template cannot be saved, as a fixed sentence (it names a path, never a value), or null.
 * `{{query}}` and `{{limit}}` are the only placeholders, and each must be a whole value: a placeholder inside
 * longer text would mean building a string around the search words, which is never done.
 */
export function actorInputError(input: unknown): string | null {
  const credential = findCredentialKey(input);
  if (credential !== null) {
    return `${credential} asks for a login, cookie, session, token or private-profile setting. Vendor reads are for public content only.`;
  }
  const counter = { keys: 0 };
  return walk(input, '', 0, counter);
}

/** Any `{{...}}` inside a text. Two searches, not a pattern: `{{{{{{...` made the pattern slow (CodeQL js/polynomial-redos). */
function holdsPlaceholder(value: string): boolean {
  const open = value.indexOf('{{');
  return open !== -1 && value.includes('}}', open + 2);
}

function walk(
  value: unknown,
  path: string,
  depth: number,
  counter: { keys: number },
): string | null {
  if (depth > ACTOR_INPUT_MAX_DEPTH) {
    return `${path === '' ? 'input' : path} is nested too deep.`;
  }
  if (typeof value === 'string') {
    if (value === ACTOR_PLACEHOLDER_QUERY || value === ACTOR_PLACEHOLDER_LIMIT) {
      return null;
    }
    if (holdsPlaceholder(value)) {
      return `${path} uses a placeholder inside other text. Only a whole value of {{query}} or {{limit}} is allowed.`;
    }
    return value.length > ACTOR_INPUT_MAX_STRING_CHARS ? `${path} is too long.` : null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? null : `${path} is not a finite number.`;
  }
  if (typeof value === 'boolean' || value === null) {
    return null;
  }
  if (Array.isArray(value)) {
    if (value.length > ACTOR_INPUT_MAX_ARRAY_ITEMS) {
      return `${path} has too many items.`;
    }
    for (const [index, item] of value.entries()) {
      const error = walk(item, `${path}[${String(index)}]`, depth + 1, counter);
      if (error !== null) {
        return error;
      }
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      counter.keys += 1;
      if (counter.keys > ACTOR_INPUT_MAX_KEYS) {
        return 'The input has too many properties.';
      }
      const error = walk(item, path === '' ? key : `${path}.${key}`, depth + 1, counter);
      if (error !== null) {
        return error;
      }
    }
    return null;
  }
  return `${path} is not a JSON value.`;
}

/**
 * The input an actor run is started with: the template, with each whole-value `{{query}}` replaced by the search
 * words and each `{{limit}}` by the number. The values go in as JSON values into a copied tree, so the words can
 * never change the shape of the input and are never re-read as a placeholder (one pass, no string building).
 */
export function fillActorInput(
  template: Record<string, unknown>,
  query: string,
  limit: number,
): Record<string, unknown> {
  return fill(template as InputNode, query, limit) as Record<string, unknown>;
}

function fill(node: InputNode, query: string, limit: number): InputNode {
  if (typeof node === 'string') {
    if (node === ACTOR_PLACEHOLDER_QUERY) {
      return query;
    }
    return node === ACTOR_PLACEHOLDER_LIMIT ? limit : node;
  }
  if (Array.isArray(node)) {
    return node.map((item) => fill(item, query, limit));
  }
  if (typeof node === 'object' && node !== null) {
    return Object.fromEntries(
      Object.entries(node).map(([key, item]) => [key, fill(item, query, limit)]),
    );
  }
  return node;
}
