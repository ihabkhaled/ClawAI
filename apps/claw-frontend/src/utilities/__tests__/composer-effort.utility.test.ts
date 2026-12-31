import { describe, expect, it } from 'vitest';

import { COMPOSER_EFFORT_OPTIONS } from '@/constants/composer-effort.constants';
import { ComposerEffort } from '@/enums/composer-effort.enum';
import {
  effortHeaderFor,
  readEffortNotice,
  shownEffortOf,
} from '@/utilities/composer-effort.utility';

describe('composer effort', () => {
  it('offers Instant, Low, Medium, High, Ultra and Max, lowest first', () => {
    expect(COMPOSER_EFFORT_OPTIONS.map((option) => option.value)).toEqual([
      'MINIMAL',
      'LOW',
      'MEDIUM',
      'HIGH',
      'XHIGH',
      'MAX',
    ]);
  });

  it('sends nothing until the user picks, and nothing outside the chat routes', () => {
    expect(effortHeaderFor('/chat-messages', null)).toEqual({});
    expect(effortHeaderFor('/connectors', ComposerEffort.MAX)).toEqual({});
  });

  it('sends every picked level, Instant and Low included', () => {
    for (const { value } of COMPOSER_EFFORT_OPTIONS) {
      expect(effortHeaderFor('/chat-messages/parallel', value)).toEqual({
        'X-Claw-Effort': value,
      });
    }
  });

  it('reads the downgrade note and ignores anything else', () => {
    expect(readEffortNotice({ effortNotice: { requested: 'MAX', applied: 'HIGH' } })).toEqual({
      requested: 'MAX',
      applied: 'HIGH',
    });
    expect(readEffortNotice({ effortNotice: 'x' })).toBeNull();
    expect(readEffortNotice(null)).toBeNull();
    expect(readEffortNotice(undefined)).toBeNull();
  });
});

// The tick is the level the server says it sends (QA B1-effort, 2026-12-31).
describe('shownEffortOf', () => {
  const options = {
    enabled: true,
    levels: [ComposerEffort.INSTANT, ComposerEffort.LOW, ComposerEffort.HIGH],
    applied: { MAX: ComposerEffort.HIGH, HIGH: ComposerEffort.HIGH, MINIMAL: ComposerEffort.LOW },
    defaultLevel: ComposerEffort.LOW,
  };

  it.each([
    [null, ComposerEffort.LOW],
    [ComposerEffort.MAX, ComposerEffort.HIGH],
    [ComposerEffort.INSTANT, ComposerEffort.LOW],
  ])('pick %s shows %s', (picked, shown) => {
    expect(shownEffortOf(picked, options)).toBe(shown);
  });

  it('shows Instant when nothing is sent, and the pick while no model is named', () => {
    expect(shownEffortOf(null, { ...options, defaultLevel: null })).toBe(ComposerEffort.INSTANT);
    expect(shownEffortOf(ComposerEffort.MAX, { enabled: true, levels: ['MAX'] })).toBe(
      ComposerEffort.MAX,
    );
    expect(shownEffortOf(ComposerEffort.MAX, undefined)).toBe(ComposerEffort.MAX);
  });
});
