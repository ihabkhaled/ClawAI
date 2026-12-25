import { describe, expect, it } from 'vitest';

import { formatShortDateTime } from '@/utilities/format.utility';

describe('formatShortDateTime', () => {
  const iso = '2026-12-25T11:41:00.000Z';

  it.each(['ar', 'de', 'en'])('writes the time in the app language (%s)', (locale) => {
    expect(formatShortDateTime(iso, locale)).toBe(
      new Date(iso).toLocaleDateString(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    );
  });

  it('does not write English month names in German or Arabic', () => {
    expect(formatShortDateTime(iso, 'de')).toContain('Dez');
    expect(formatShortDateTime(iso, 'ar')).not.toContain('Dec');
  });
});
