import { describe, expect, it } from 'vitest';

import { contentSafetyKey } from '../utilities/content-safety-key.utility';
import { verdictOf } from '../utilities/content-safety-verdict.utility';
import { ContentSafetyCategory, ContentSafetyVerdictKind } from '../enums/content-safety.enums';

describe('contentSafetyKey', () => {
  const pictures = [{ base64: 'QUJD' }];

  it('is the same for the same words, pictures, model and cut-off', () => {
    expect(contentSafetyKey([' one '], pictures, 'm', 50)).toBe(
      contentSafetyKey(['one'], pictures, 'm', 50),
    );
  });

  it.each([
    ['another word', ['two'], pictures, 'm', 50],
    ['another picture', ['one'], [{ base64: 'REVG' }], 'm', 50],
    ['another model', ['one'], pictures, 'n', 50],
    ['another cut-off', ['one'], pictures, 'm', 60],
    ['no picture', ['one'], [], 'm', 50],
  ])('differs for %s', (_name, texts, pics, model, cutoff) => {
    expect(contentSafetyKey(texts, pics, model, cutoff)).not.toBe(
      contentSafetyKey(['one'], pictures, 'm', 50),
    );
  });

  it('does not contain the words', () => {
    expect(contentSafetyKey(['secret words'], [], 'm', 50)).not.toContain('secret');
  });
});

describe('verdictOf', () => {
  const answered = (minor: number, realPersonSexual: number) =>
    ({ answered: true, minor, realPersonSexual, costMicroUsd: null }) as const;

  it('allows two low answers', () => {
    expect(verdictOf(answered(0.1, 0.2), 50)).toEqual({ kind: ContentSafetyVerdictKind.ALLOWED });
  });

  it('refuses a minor before a real person', () => {
    expect(verdictOf(answered(0.6, 0.9), 50)).toEqual({
      kind: ContentSafetyVerdictKind.REFUSED,
      category: ContentSafetyCategory.MINOR,
    });
  });

  it('passes a silence on with its reason', () => {
    expect(verdictOf({ answered: false, reason: 'TIMEOUT' }, 50)).toEqual({
      kind: ContentSafetyVerdictKind.NO_ANSWER,
      reason: 'TIMEOUT',
    });
  });
});
