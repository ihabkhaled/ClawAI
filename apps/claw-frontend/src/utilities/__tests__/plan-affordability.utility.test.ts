import { describe, expect, it } from 'vitest';

import { AffordabilityOverrideMode } from '@/enums';
import {
  affordabilityModelKey,
  draftToRule,
  invalidDraftFields,
  overrideModeOf,
  withOverride,
} from '@/utilities/plan-affordability.utility';

describe('plan affordability helpers', () => {
  it('spells a model the way the server stores it', () => {
    expect(affordabilityModelKey(' gemini ', 'models/Gemini-X')).toBe('GEMINI/gemini-x');
  });

  it('keeps an entry in one list only and can clear it', () => {
    const hidden = withOverride(
      { show: ['ULTRA'], hide: [] },
      'ULTRA',
      AffordabilityOverrideMode.HIDE,
    );
    expect(hidden).toEqual({ show: [], hide: ['ULTRA'] });
    expect(overrideModeOf(hidden, 'ULTRA')).toBe(AffordabilityOverrideMode.HIDE);
    const cleared = withOverride(hidden, 'ULTRA', AffordabilityOverrideMode.AUTOMATIC);
    expect(cleared).toEqual({ show: [], hide: [] });
    expect(overrideModeOf(cleared, 'ULTRA')).toBe(AffordabilityOverrideMode.AUTOMATIC);
  });

  it('sends only the preview numbers that make sense', () => {
    expect(draftToRule({ tokens: '500000', inputShare: '80', periodDays: '' })).toEqual({
      tokens: 500_000,
      inputShareBps: 8_000,
    });
    expect(draftToRule({ tokens: '0', inputShare: '101', periodDays: 'x' })).toEqual({});
  });
});

describe('invalidDraftFields', () => {
  it('names every typed value the preview cannot use', () => {
    expect(invalidDraftFields({ tokens: '0', inputShare: '150', periodDays: '367' })).toEqual([
      'tokens',
      'inputShare',
      'periodDays',
    ]);
  });

  it('accepts blanks and values in range', () => {
    expect(invalidDraftFields({ tokens: '', inputShare: '100', periodDays: '' })).toEqual([]);
  });
});
