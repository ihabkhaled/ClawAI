import { describe, expect, it } from 'vitest';

import { FileErrorCode } from '../file-error-code.enum';
import {
  FILE_TRY_END_CODES,
  fileTryChargeId,
  fileTryChargePrefix,
  fileTryEndVerdict,
  isFileTryChargeId,
  parseFileHoldKey,
  parseFileTryRefund,
} from '../file-try-end';

describe('fileTryEndVerdict: whose fault ended a file try', () => {
  it('has an answer for every error code that exists, so a new code cannot be forgotten', () => {
    for (const code of Object.values(FileErrorCode)) {
      expect(FILE_TRY_END_CODES, `FileErrorCode.${code}`).toHaveProperty(code);
    }
  });

  it('has an answer for every release cause the allowance knows', () => {
    for (const cause of ['HANDED_OVER', 'CANCELLED', 'BUSY']) {
      expect(FILE_TRY_END_CODES, cause).toHaveProperty(cause);
    }
  });

  // The whole table, written out: changing a verdict is a decision, never a side effect.
  it.each([
    // The user, or the user's own input, ended it.
    ['CANCELLED', false],
    ['HANDED_OVER', false],
    ['WRITER_DECLINED', false],
    ['TOO_LONG', false],
    ['CONTENT_TRUNCATED', false],
    ['SOURCE_SCAN_REFUSED', false],
    [FileErrorCode.UNSUPPORTED_FORMAT, false],
    [FileErrorCode.UNSUPPORTED_SOURCE, false],
    [FileErrorCode.SOURCE_MISSING, false],
    [FileErrorCode.NOT_READY, false],
    [FileErrorCode.EXPIRED, false],
    [FileErrorCode.SOURCE_CORRUPT, false],
    [FileErrorCode.PASSWORD_REQUIRED, false],
    [FileErrorCode.WRONG_PASSWORD, false],
    [FileErrorCode.PROTECTED_CONTENT, false],
    [FileErrorCode.LIMIT_EXCEEDED, false],
    [FileErrorCode.PLAN_LIMIT, false],
    [FileErrorCode.CREDIT, false],
    [FileErrorCode.REFUSED_UNSAFE, false],
    [FileErrorCode.LINK_IS_A_PAGE, false],
    [FileErrorCode.BLOCKED_BY_SITE, false],
    [FileErrorCode.BLOCKED_ADDRESS, false],
    [FileErrorCode.UNREACHABLE, false],
    [FileErrorCode.PARTIAL, false],
    [FileErrorCode.NO_AUDIO_TRACK, false],
    [FileErrorCode.NO_SUBTITLE_TRACK, false],
    [FileErrorCode.TARGET_SIZE_UNREACHABLE, false],
    [FileErrorCode.XFA_FORM, false],
    [FileErrorCode.NEEDS_CONFIRM, false],
    // Our renderer, worker, scanner, storage or model, or our own restart or clock.
    ['BUSY', true],
    ['ABANDONED', true],
    ['INTERNAL_ERROR', true],
    ['WRITER_FAILED', true],
    ['NO_CONTENT', true],
    ['CANNOT_WRITE', true],
    ['EMPTY_CONTENT', true],
    ['CONVERSION_FAILURE', true],
    ['STORAGE_TIMEOUT', true],
    [FileErrorCode.VERIFY_FAILED, true],
    [FileErrorCode.SCAN_REFUSED, true],
    [FileErrorCode.SCANNER_UNAVAILABLE, true],
    [FileErrorCode.TIMEOUT, true],
    [FileErrorCode.BUSY, true],
    [FileErrorCode.ENGINE_UNAVAILABLE, true],
    [FileErrorCode.CONVERSION_FAILED, true],
    [FileErrorCode.STORAGE_FAILED, true],
  ])('%s is ours: %s', (code, ours) => {
    expect(fileTryEndVerdict(code)).toBe(ours);
  });

  it('lists exactly the error codes, the release causes and the codes of the services, nothing else', () => {
    const own = [
      'HANDED_OVER',
      'CANCELLED',
      'ABANDONED',
      'INTERNAL_ERROR',
      'WRITER_FAILED',
      'WRITER_DECLINED',
      'NO_CONTENT',
      'CANNOT_WRITE',
      'TOO_LONG',
      'EMPTY_CONTENT',
      'CONTENT_TRUNCATED',
      'CONVERSION_FAILURE',
      'STORAGE_TIMEOUT',
      'SOURCE_SCAN_REFUSED',
    ];
    expect(new Set(Object.keys(FILE_TRY_END_CODES))).toEqual(
      new Set([...Object.values(FileErrorCode), ...own]),
    );
  });

  it('never owes a refund for a code it does not know, or for no code at all', () => {
    expect(fileTryEndVerdict('SOMETHING_NEW')).toBe(false);
    expect(fileTryEndVerdict(null)).toBe(false);
    expect(fileTryEndVerdict(undefined)).toBe(false);
    expect(fileTryEndVerdict('')).toBe(false);
    // Inherited names are not codes.
    expect(fileTryEndVerdict('constructor')).toBe(false);
    expect(fileTryEndVerdict('__proto__')).toBe(false);
  });
});

describe('the name of a charged call', () => {
  const turn = { userMessageId: 'm1', regenerateCounter: 2 };

  it('is built from the message and the regenerate counter, and is unique per call', () => {
    expect(fileTryChargePrefix(turn)).toBe('filetry:m1:2:');
    expect(fileTryChargeId(turn, 'w1')).toBe('filetry:m1:2:w1');
    expect(fileTryChargeId(turn, 'w2')).not.toBe(fileTryChargeId(turn, 'w1'));
    expect(fileTryChargeId(turn, 'w1').startsWith(fileTryChargePrefix(turn))).toBe(true);
  });

  it('keeps one turn from reaching the charges of another', () => {
    // m1:2 is not a prefix of m1:20 or m10:2
    expect(fileTryChargeId({ userMessageId: 'm1', regenerateCounter: 20 }, 'x')).not.toMatch(
      /^filetry:m1:2:/u,
    );
    expect(fileTryChargeId({ userMessageId: 'm10', regenerateCounter: 2 }, 'x')).not.toMatch(
      /^filetry:m1:2:/u,
    );
  });

  it('refuses a part that could change what it names', () => {
    expect(() => fileTryChargeId({ userMessageId: 'a:b', regenerateCounter: 0 }, 'x')).toThrow(
      RangeError,
    );
    expect(() => fileTryChargeId(turn, 'a:b')).toThrow(RangeError);
    expect(() => fileTryChargeId(turn, '')).toThrow(RangeError);
    expect(() => fileTryChargeId({ userMessageId: '', regenerateCounter: 0 }, 'x')).toThrow(
      RangeError,
    );
    expect(() => fileTryChargeId({ userMessageId: 'm1', regenerateCounter: -1 }, 'x')).toThrow(
      RangeError,
    );
  });

  it('recognises its own ids', () => {
    expect(isFileTryChargeId('filetry:m1:0:w1')).toBe(true);
    expect(isFileTryChargeId('file:m1:0:0')).toBe(false);
    expect(isFileTryChargeId('m1:0:ask')).toBe(false);
  });
});

describe('parseFileHoldKey', () => {
  it('reads the turn out of the key of one file slot', () => {
    expect(parseFileHoldKey('file:m1:3:2')).toEqual({ userMessageId: 'm1', regenerateCounter: 2 });
  });

  it('does not read a retry key or anything else', () => {
    expect(parseFileHoldKey('file:gen1:retry:1')).toBeNull();
    expect(parseFileHoldKey('file:once:6a1c')).toBeNull();
    expect(parseFileHoldKey('filetry:m1:0:w1')).toBeNull();
    expect(parseFileHoldKey('')).toBeNull();
  });
});

describe('parseFileTryRefund: what auth-service answered', () => {
  it('reads each of the four answers, without anything extra', () => {
    const refunded = { state: 'REFUNDED', tokens: 1200, creditMicroUsd: 0 };
    expect(parseFileTryRefund({ ...refunded, extra: 1 })).toEqual(refunded);
    expect(parseFileTryRefund({ state: 'NOT_OWED', tokens: 5 })).toEqual({ state: 'NOT_OWED' });
    expect(parseFileTryRefund({ state: 'CAPPED' })).toEqual({ state: 'CAPPED' });
    expect(parseFileTryRefund({ state: 'PENDING' })).toEqual({ state: 'PENDING' });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a text', 'REFUNDED'],
    ['an unknown state', { state: 'DONE', tokens: 1, creditMicroUsd: 1 }],
    ['no figures', { state: 'REFUNDED' }],
    ['no credit figure', { state: 'REFUNDED', tokens: 1 }],
    ['a figure as text', { state: 'REFUNDED', tokens: '1', creditMicroUsd: 0 }],
    ['a negative figure', { state: 'REFUNDED', tokens: -1, creditMicroUsd: 0 }],
    ['a broken figure', { state: 'REFUNDED', tokens: 0.5, creditMicroUsd: 0 }],
    ['a figure beyond counting', { state: 'REFUNDED', tokens: 0, creditMicroUsd: 2 ** 60 }],
  ])('promises no refund on %s', (_, answer) => {
    expect(parseFileTryRefund(answer)).toEqual({ state: 'PENDING' });
  });
});
