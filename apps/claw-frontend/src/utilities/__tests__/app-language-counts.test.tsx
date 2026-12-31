import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CompareResultCard } from '@/components/chat/compare-result-card';
import { ParallelResponseCard } from '@/components/chat/parallel-response-card';
import { StreamMetricsHud } from '@/components/chat/stream/stream-metrics-hud';
import { ParallelModelStatus } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider } from '@/lib/i18n/locale-context';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import { formatStreamTokens } from '@/utilities/stream-format.utility';

vi.mock('@/components/chat/attachments/attachment-delivery-chip', () => ({
  AttachmentDeliveryChip: () => null,
}));

const NATIVE_DIGIT = /[\u0660-\u0669\u06F0-\u06F9]/u;
const nativeToLocaleString = Number.prototype.toLocaleString;

// The browser is set to Arabic (Egypt): a number formatted without a language gets Arabic digits.
beforeEach(() => {
  vi.spyOn(Number.prototype, 'toLocaleString').mockImplementation(function (
    this: number,
    locales?: Intl.LocalesArgument,
    options?: Intl.NumberFormatOptions,
  ) {
    return nativeToLocaleString.call(this, locales ?? 'ar-EG', options);
  });
});
afterEach(() => vi.restoreAllMocks());

const response = {
  provider: 'GEMINI',
  model: 'gemini-x',
  content: 'x',
  latencyMs: 10,
  inputTokens: 12_000,
  outputTokens: 345,
  status: ParallelModelStatus.COMPLETED,
  errorMessage: null,
};

describe('token counts follow the app language, not the browser, in Latin digits', () => {
  it('formats a count for the given language', () => {
    expect(formatStreamTokens(12_345, Locale.EN)).toBe('12,345');
    expect(formatStreamTokens(12_345, Locale.DE)).toBe('12.345');
    expect(formatStreamTokens(12_345, Locale.AR)).not.toMatch(NATIVE_DIGIT);
    expect(formatStreamTokens(12_345, Locale.FA)).not.toMatch(NATIVE_DIGIT);
  });

  it.each([Locale.EN, Locale.AR, Locale.FA])(
    '[%s] on the compare cards and the live HUD',
    (locale) => {
      const dictionary = getDictionary(locale);
      const t = (key: string): string => resolveTranslation(dictionary, key);
      const { container } = render(
        <LocaleProvider initialLocale={locale} initialDictionary={dictionary}>
          <CompareResultCard response={response} isFastest={false} isBest={false} t={t} />
          <ParallelResponseCard response={response} isFastest={false} t={t} />
          <StreamMetricsHud metrics={{ generatedTokens: 12_345 } as never} />
        </LocaleProvider>,
      );
      expect(container.textContent).toContain('12,345');
      expect(container.textContent).toContain('12,000');
      expect(container.textContent).not.toMatch(NATIVE_DIGIT);
    },
  );
});
