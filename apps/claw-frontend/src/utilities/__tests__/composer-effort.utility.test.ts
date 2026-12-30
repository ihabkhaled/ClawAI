import { describe, expect, it } from 'vitest';

import { COMPOSER_EFFORT_OPTIONS } from '@/constants/composer-effort.constants';
import { ComposerEffort } from '@/enums/composer-effort.enum';
import { effortHeaderFor, readEffortNotice } from '@/utilities/composer-effort.utility';

describe('composer effort', () => {
  it('offers Instant, Low, Medium, High, Extra high and Max, lowest first', () => {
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
