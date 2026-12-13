import { describe, expect, it } from 'vitest';

import {
  highlightMaybeConfirmText,
  highlightMaybePickBody,
  highlightMaybePriceText,
} from '@/utilities/highlight-maybe.utility';

import { englishT, highlightMaybeList } from './highlight-ui.fixture';

describe('highlight maybe utility', () => {
  it('sends an empty body when the job maximum already covers the pick', () => {
    expect(highlightMaybePickBody(highlightMaybeList())).toEqual({});
    expect(highlightMaybePickBody(undefined)).toEqual({});
  });

  it('carries the required maximum when the job needs a raise', () => {
    const list = highlightMaybeList({ requiredApprovedMaxMicroUsd: 1_250_000 });
    expect(highlightMaybePickBody(list)).toEqual({ approvedMaxMicroUsd: 1_250_000 });
  });

  it('prices a pick, and says no charge when it is free', () => {
    expect(highlightMaybePriceText(highlightMaybeList(), englishT, 'en')).toBe('Costs $0.03');
    expect(
      highlightMaybePriceText(highlightMaybeList({ pickCostMicroUsd: 0 }), englishT, 'en'),
    ).toBe('No charge');
  });

  it('adds the raise to the confirm text only when there is one', () => {
    const plain = highlightMaybeConfirmText(highlightMaybeList(), englishT, 'en');
    expect(plain).toContain('$0.03');
    expect(plain).not.toContain('raised');
    const raised = highlightMaybeConfirmText(
      highlightMaybeList({ requiredApprovedMaxMicroUsd: 1_250_000 }),
      englishT,
      'en',
    );
    expect(raised).toContain('raised to $1.25');
  });
});
