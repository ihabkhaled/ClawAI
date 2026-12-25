// ADR-257: when a user's token windows have room, as chat reads them. Pure rules.
import { HighlightErrorCode, QuotaWindow } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_TOKEN_MIN_ROOM } from '../constants/highlight-token-quota.constants';
import type { HighlightTokenQuota } from '../types/highlight-token.types';
import { highlightCallTokenBound } from '../utilities/highlight-token-estimate.utility';
import {
  hasHighlightTokenRoom,
  highlightTokenGateError,
  highlightTokenHoldFits,
  highlightTokenRoom,
} from '../utilities/highlight-token-room.utility';

const quota = (overrides: Partial<HighlightTokenQuota> = {}): HighlightTokenQuota => ({
  dailyLimit: 1_000,
  used: 100,
  unlimited: false,
  adminBypass: false,
  windows: [{ window: QuotaWindow.DAY, limit: 1_000, used: 100 }],
  ...overrides,
});

const EMPTY_DAY: Partial<HighlightTokenQuota> = {
  used: 1_000,
  windows: [{ window: QuotaWindow.DAY, limit: 1_000, used: 1_000 }],
};

describe('highlightTokenRoom', () => {
  it('is the room of the tightest enforced window', () => {
    expect(
      highlightTokenRoom(
        quota({
          windows: [
            { window: QuotaWindow.DAY, limit: 1_000, used: 100 },
            { window: QuotaWindow.WEEK, limit: 2_000, used: 1_900 },
            { window: QuotaWindow.MONTH, limit: null, used: 9_999 },
          ],
        }),
      ),
    ).toBe(100);
  });

  it('skips an unlimited window and never goes below zero', () => {
    expect(
      highlightTokenRoom(quota({ windows: [{ window: QuotaWindow.DAY, limit: null, used: 5 }] })),
    ).toBe(Math.max(0, 1_000 - 100));
    expect(highlightTokenRoom(quota({ used: 5_000, windows: [] }))).toBe(0);
  });

  it('reads the day alone from an older auth-service that sends no windows, never "no limit"', () => {
    const { windows: _windows, ...older } = quota({ used: 900 });
    expect(highlightTokenRoom(older)).toBe(100);
  });

  it('is unlimited for an administrator and an unlimited plan', () => {
    expect(highlightTokenRoom(quota({ adminBypass: true }))).toBeNull();
    expect(highlightTokenRoom(quota({ unlimited: true }))).toBeNull();
  });
});

describe('hasHighlightTokenRoom', () => {
  it('needs the smallest useful reply, as chat does', () => {
    const at = (room: number) =>
      quota({ windows: [{ window: QuotaWindow.DAY, limit: 1_000, used: 1_000 - room }] });
    expect(hasHighlightTokenRoom(at(HIGHLIGHT_TOKEN_MIN_ROOM))).toBe(true);
    expect(hasHighlightTokenRoom(at(HIGHLIGHT_TOKEN_MIN_ROOM - 1))).toBe(false);
    expect(hasHighlightTokenRoom(at(0))).toBe(false);
  });

  it('treats a limit of 0 as switched off', () => {
    expect(
      hasHighlightTokenRoom(quota({ windows: [{ window: QuotaWindow.DAY, limit: 0, used: 0 }] })),
    ).toBe(false);
  });
});

describe('highlightTokenHoldFits', () => {
  it('fits only when every window can take the whole hold', () => {
    const windows = [
      { window: QuotaWindow.DAY, limit: 1_000, used: 0 },
      { window: QuotaWindow.WEEK, limit: 1_000, used: 600 },
    ];
    expect(highlightTokenHoldFits(quota({ windows }), 400)).toBe(true);
    expect(highlightTokenHoldFits(quota({ windows }), 401)).toBe(false);
    expect(highlightTokenHoldFits(quota({ adminBypass: true }), 9_999_999)).toBe(true);
  });
});

describe('highlightTokenGateError', () => {
  it('refuses a user with no room, with the one stable code', () => {
    expect(highlightTokenGateError({ isAdmin: false, tokenQuota: quota(EMPTY_DAY) })).toBe(
      HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED,
    );
  });

  it('never refuses an administrator or an answer with no quota figures', () => {
    expect(highlightTokenGateError({ isAdmin: true, tokenQuota: quota(EMPTY_DAY) })).toBeNull();
    expect(highlightTokenGateError({ isAdmin: false, tokenQuota: null })).toBeNull();
  });
});

describe('highlightCallTokenBound', () => {
  it('counts the prompt at 3 characters a token, a sheet at 2000, and every allowed output token', () => {
    expect(
      highlightCallTokenBound({ promptChars: 3_000, imageCount: 2, maxOutputTokens: 500 }),
    ).toBe(1_000 + 4_000 + 500);
    expect(highlightCallTokenBound({ promptChars: 1, imageCount: 0, maxOutputTokens: 0 })).toBe(1);
  });

  it('never asks auth for more than it accepts', () => {
    expect(
      highlightCallTokenBound({
        promptChars: 99_999_999,
        imageCount: 99,
        maxOutputTokens: 99_999_999,
      }),
    ).toBe(10_000_000);
  });
});

describe('the monthly money limit (REQ-QUOTA-001)', () => {
  it.each([
    ['token windows with room', {}],
    ['an unlimited plan', { unlimited: true }],
  ])('leaves no room on %s, under its own code', (_label, extra) => {
    const reached = quota({ ...extra, providerCostReached: true });

    expect(highlightTokenGateError({ isAdmin: false, tokenQuota: reached })).toBe(
      HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED,
    );
    expect(highlightTokenHoldFits(reached, 1)).toBe(false);
  });

  it('is named before a used-up day, as chat names it', () => {
    const both = quota({ ...EMPTY_DAY, providerCostReached: true });

    expect(highlightTokenGateError({ isAdmin: false, tokenQuota: both })).toBe(
      HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED,
    );
  });

  it('never applies to an administrator', () => {
    const reached = quota({ providerCostReached: true, adminBypass: true });

    expect(highlightTokenGateError({ isAdmin: true, tokenQuota: reached })).toBeNull();
    expect(highlightTokenGateError({ isAdmin: false, tokenQuota: reached })).toBeNull();
    expect(highlightTokenHoldFits(reached, 1)).toBe(true);
  });

  it('is not reached when the answer says nothing', () => {
    expect(highlightTokenGateError({ isAdmin: false, tokenQuota: quota() })).toBeNull();
    expect(highlightTokenHoldFits(quota(), 1)).toBe(true);
  });
});
