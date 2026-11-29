import { ASCII_CODE_POINT_LIMIT } from '../../../common/constants/case-fold.constants';
import {
  NAMED_ACTIVE_PREFIX,
  NAMED_ACTIVE_UNIT,
  NAMED_EXPERT_LAYOUT_END,
  NAMED_EXPERT_LAYOUT_JOIN,
  NAMED_TOTAL_UNITS,
  PARAMETER_SIZE_WHITESPACE,
  RUNTIME_ACTIVE_WORD,
  RUNTIME_SIZE_UNITS,
} from '../constants/model-parameter-count.constants';
import type {
  DecimalAmountRead,
  ParameterSizeToken,
  RuntimeSizeRead,
} from '../types/model-parameter-count.types';

function isDigit(character: string): boolean {
  return character.length === 1 && character >= '0' && character <= '9';
}

/** `[a-z0-9]`: what may not touch a size token in a normalised model key. */
function isLowerAlphanumeric(character: string): boolean {
  return isDigit(character) || (character.length === 1 && character >= 'a' && character <= 'z');
}

function isOneOf(character: string, set: string): boolean {
  return character.length === 1 && set.includes(character);
}

function skipWhitespace(text: string, index: number): number {
  let position = index;
  while (position < text.length && PARAMETER_SIZE_WHITESPACE.test(text.charAt(position))) {
    position += 1;
  }
  return position;
}

/** ASCII letters compared without case, as a non-unicode `i` pattern compares them. */
function startsWithAsciiIgnoringCase(text: string, index: number, word: string): boolean {
  const candidate = text.slice(index, index + word.length);
  return (
    candidate.length === word.length &&
    [...candidate].every(
      (character) => character.length === 1 && character.charCodeAt(0) < ASCII_CODE_POINT_LIMIT,
    ) &&
    candidate.toLowerCase() === word
  );
}

/**
 * The number `\d+\.?\d*` reads at `start`: the digit run, then a dot and the digits
 * after it when a dot follows. A size pattern never had any other way to place its
 * unit, so this is the only reading that could match. Null when no digit is there.
 */
export function readDecimalAmount(text: string, start: number): DecimalAmountRead | null {
  let end = start;
  while (isDigit(text.charAt(end))) {
    end += 1;
  }
  if (end === start) {
    return null;
  }
  if (text.charAt(end) === '.') {
    end += 1;
    while (isDigit(text.charAt(end))) {
      end += 1;
    }
  }
  return { amount: text.slice(start, end), end };
}

/**
 * Every total a model name states, in order: what
 * `key.matchAll(/(?<![a-z0-9.])(\d+\.?\d*)([bt])(?![a-z0-9])/g)` returned. A digit run
 * is read once, from its first digit, so the cost is linear in the key.
 */
export function findNamedTotalSizes(key: string): ParameterSizeToken[] {
  const tokens: ParameterSizeToken[] = [];
  let index = 0;
  while (index < key.length) {
    const before = index === 0 ? '' : key.charAt(index - 1);
    const read =
      before === '.' || isLowerAlphanumeric(before) ? null : readDecimalAmount(key, index);
    if (read === null) {
      index += 1;
      continue;
    }
    const unit = key.charAt(read.end);
    if (isOneOf(unit, NAMED_TOTAL_UNITS) && !isLowerAlphanumeric(key.charAt(read.end + 1))) {
      tokens.push({ amount: read.amount, unit });
      index = read.end + 1;
    } else {
      index = read.end;
    }
  }
  return tokens;
}

/** The active share a MoE name appends (`-a22b` → `22`): what `/-a(\d+\.?\d*)b(?![a-z0-9])/` captured. */
export function findNamedActiveAmount(key: string): string | null {
  let at = key.indexOf(NAMED_ACTIVE_PREFIX);
  while (at !== -1) {
    const read = readDecimalAmount(key, at + NAMED_ACTIVE_PREFIX.length);
    if (
      read !== null &&
      key.charAt(read.end) === NAMED_ACTIVE_UNIT &&
      !isLowerAlphanumeric(key.charAt(read.end + 1))
    ) {
      return read.amount;
    }
    at = key.indexOf(NAMED_ACTIVE_PREFIX, at + 1);
  }
  return null;
}

/** A `17b-16e` total/expert layout anywhere in the key: what `/\d+b-\d+e(?![a-z0-9])/` tested. */
export function hasNamedExpertLayout(key: string): boolean {
  let index = 0;
  while (index < key.length) {
    if (!isDigit(key.charAt(index))) {
      index += 1;
      continue;
    }
    let end = index;
    while (isDigit(key.charAt(end))) {
      end += 1;
    }
    if (key.startsWith(NAMED_EXPERT_LAYOUT_JOIN, end)) {
      let expertsEnd = end + NAMED_EXPERT_LAYOUT_JOIN.length;
      while (isDigit(key.charAt(expertsEnd))) {
        expertsEnd += 1;
      }
      if (
        expertsEnd > end + NAMED_EXPERT_LAYOUT_JOIN.length &&
        key.charAt(expertsEnd) === NAMED_EXPERT_LAYOUT_END &&
        !isLowerAlphanumeric(key.charAt(expertsEnd + 1))
      ) {
        return true;
      }
    }
    index = end;
  }
  return false;
}

/** `\s*<number>\s*<unit>\s*` read from `start`; returns the token and where it stops. */
function readRuntimeSize(text: string, start: number): RuntimeSizeRead | null {
  const read = readDecimalAmount(text, skipWhitespace(text, start));
  if (read === null) {
    return null;
  }
  const unitAt = skipWhitespace(text, read.end);
  const unit = text.charAt(unitAt);
  return isOneOf(unit, RUNTIME_SIZE_UNITS)
    ? { token: { amount: read.amount, unit }, end: skipWhitespace(text, unitAt + 1) }
    : null;
}

/** A runtime's total, the whole text: what `/^\s*(\d+\.?\d*)\s*([kmbt])\s*$/i` captured. */
export function readRuntimeTotalSize(text: string): ParameterSizeToken | null {
  const size = readRuntimeSize(text, 0);
  return size !== null && size.end === text.length ? size.token : null;
}

/**
 * A runtime's active share after the "(": what
 * `/^\s*(\d+\.?\d*)\s*([kmbt])\s*active\s*\)\s*$/i` captured.
 */
export function readRuntimeActiveSize(text: string): ParameterSizeToken | null {
  const size = readRuntimeSize(text, 0);
  if (size === null || !startsWithAsciiIgnoringCase(text, size.end, RUNTIME_ACTIVE_WORD)) {
    return null;
  }
  const closeAt = skipWhitespace(text, size.end + RUNTIME_ACTIVE_WORD.length);
  return text.charAt(closeAt) === ')' && skipWhitespace(text, closeAt + 1) === text.length
    ? size.token
    : null;
}
