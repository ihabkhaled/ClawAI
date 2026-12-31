import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RuntimeMetricsHud } from '@/components/chat/runtime-progress/RuntimeMetricsHud';
import { StreamMetricsHud } from '@/components/chat/stream/stream-metrics-hud';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider } from '@/lib/i18n/locale-context';
import { getDictionary } from '@/lib/i18n/translations';

const metrics = {
  progressPercent: 40,
  tokensPerSecond: 12.5,
  timeToFirstTokenMs: 900,
  generatedTokens: 12_345,
};

/** In Arabic and Persian "12.5 tok/s" reads "tok/s 12.5" unless it is its own left-to-right run. */
describe.each([
  ['StreamMetricsHud', <StreamMetricsHud key="s" metrics={metrics as never} />],
  ['RuntimeMetricsHud', <RuntimeMetricsHud key="r" metrics={metrics as never} usage={null} />],
])('%s in a right-to-left language', (_name, hud) => {
  it.each([Locale.AR, Locale.FA])('[%s] isolates the speed and the first-token time', (locale) => {
    const { container } = render(
      <LocaleProvider initialLocale={locale} initialDictionary={getDictionary(locale)}>
        {hud}
      </LocaleProvider>,
    );
    const isolated = [...container.querySelectorAll('bdi')];
    expect(isolated.map((node) => node.textContent)).toContain('12.5 tok/s');
    expect(isolated.find((node) => node.textContent === '12.5 tok/s')).toHaveAttribute(
      'dir',
      'ltr',
    );
    // The time is written in the language's own units, so it takes its direction from them.
    expect(isolated).toHaveLength(2);
  });
});
