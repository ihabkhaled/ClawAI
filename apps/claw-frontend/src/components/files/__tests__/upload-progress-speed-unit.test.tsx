import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { UploadProgressIndicator } from '@/components/files/upload-progress-indicator';
import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import type { UploadProgressSnapshot } from '@/types';

const active = vi.hoisted(() => ({ locale: '' }));

// The real dictionaries, not a key echo: the bug lived in the formatter and the
// translation together ("0 B/s per second"), which an echo mock cannot see.
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      resolveTranslation(getDictionary(active.locale as Locale), key, params),
  }),
}));

const SNAPSHOT: UploadProgressSnapshot = {
  percent: 40,
  bytesUploaded: 4_000_000,
  totalBytes: 10_000_000,
  bytesPerSecond: 5 * 1024 * 1024,
  etaSeconds: 6,
  elapsedSeconds: 4,
};

const SPEED_LINES: Record<Locale, string> = {
  [Locale.EN]: '5.0 MB per second',
  [Locale.AR]: '5.0 MB في الثانية',
  [Locale.DE]: '5.0 MB pro Sekunde',
  [Locale.ES]: '5.0 MB por segundo',
  [Locale.FA]: '5.0 MB در ثانیه',
  [Locale.FR]: '5.0 MB par seconde',
  [Locale.HI]: '5.0 MB प्रति सेकंड',
  [Locale.IT]: '5.0 MB al secondo',
  [Locale.JA]: '5.0 MB/秒',
  [Locale.PT]: '5.0 MB por segundo',
  [Locale.RU]: '5.0 MB в секунду',
  [Locale.TH]: '5.0 MB ต่อวินาที',
  [Locale.ZH]: '每秒 5.0 MB',
};

describe('upload progress speed line', () => {
  it.each(Object.entries(SPEED_LINES))('says "per second" exactly once in %s', (locale, line) => {
    active.locale = locale;
    render(<UploadProgressIndicator progress={SNAPSHOT} />);
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.getByTestId('upload-progress-text').textContent).not.toContain('/s');
  });

  it('reads "0 B per second" before any byte has been sent', () => {
    active.locale = Locale.EN;
    render(<UploadProgressIndicator progress={{ ...SNAPSHOT, bytesPerSecond: 0 }} />);
    expect(screen.getByText('0 B per second')).toBeInTheDocument();
  });
});
