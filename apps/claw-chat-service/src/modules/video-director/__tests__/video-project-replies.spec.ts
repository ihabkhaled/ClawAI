import { describe, expect, it } from 'vitest';

import { videoProjectReply } from '../../chat-messages/utilities/video-project-reply.utility';
import { VIDEO_PROJECT_REPLIES } from '../constants/video-project-replies.constants';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';

const LOCALES = Object.keys(VIDEO_PROJECT_REPLIES) as ConfirmationLocale[];

describe('the no-credit reply', () => {
  it.each(LOCALES)('says the price of this video in %s', (locale) => {
    const text = videoProjectReply(locale, 'noCredit', 60, 1_234_000);
    expect(text).toContain('$1.24');
    expect(text).not.toContain('{price}');
  });

  it.each([
    [1, '$0.01'],
    [130_000, '$0.13'],
    [130_001, '$0.14'],
    [2_000_000, '$2.00'],
  ])('rounds %i micro-dollars up to the cent', (micro, shown) => {
    expect(videoProjectReply('en', 'noCredit', 60, micro)).toContain(shown);
  });

  it.each(['ar', 'fa'] as const)('keeps the price left to right in %s', (locale) => {
    expect(videoProjectReply(locale, 'noCredit', 60, 1_250_000)).toContain('\u2066$1.25\u2069');
  });

  it.each([undefined, 0, -5, Number.NaN, Number.POSITIVE_INFINITY, '125000'])(
    'keeps the text without a price for %s',
    (price) => {
      for (const locale of LOCALES) {
        expect(videoProjectReply(locale, 'noCredit', 60, price)).toBe(
          VIDEO_PROJECT_REPLIES[locale].noCredit,
        );
      }
    },
  );

  it('adds no price to another reply', () => {
    expect(videoProjectReply('en', 'freeUsed', 60, 1_000_000)).toBe(
      VIDEO_PROJECT_REPLIES.en.freeUsed,
    );
  });

  it('never tells a Free plan that credit unlocks filmed video', () => {
    expect(VIDEO_PROJECT_REPLIES.en.freeNeedsDrawn).toBe(
      'Filmed video needs a paid plan. The Free plan makes drawn videos.',
    );
  });
});
