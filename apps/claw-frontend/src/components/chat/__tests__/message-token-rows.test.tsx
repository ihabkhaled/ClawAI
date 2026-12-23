import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MessageTokenRows } from '@/components/chat/message-token-rows';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';

let activeLocale: Locale = Locale.EN;

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(activeLocale, key, params),
    locale: activeLocale,
  }),
}));

const totals = { steps: 7, inputTokens: 700_000, outputTokens: 2_400 };
const text = (container: HTMLElement): string => container.textContent ?? '';

describe('MessageTokenRows', () => {
  it('shows the whole request, the steps, and names the existing number as the last step', () => {
    activeLocale = Locale.EN;
    const { container } = render(
      <MessageTokenRows inputTokens={70_000} outputTokens={400} totals={totals} />,
    );

    expect(text(container)).toContain(
      `${getTranslation(Locale.EN, 'chat.provenanceRunInputTokens')}: 700,000`,
    );
    expect(text(container)).toContain(
      `${getTranslation(Locale.EN, 'chat.provenanceRunOutputTokens')}: 2,400`,
    );
    expect(text(container)).toContain(`${getTranslation(Locale.EN, 'chat.provenanceRunSteps')}: 7`);
    expect(text(container)).toContain(
      `${getTranslation(Locale.EN, 'chat.provenanceLastStepInputTokens')}: 70,000`,
    );
    expect(text(container)).toContain(getTranslation(Locale.EN, 'chat.provenanceRunNote'));
    expect(
      screen.queryByText(`${getTranslation(Locale.EN, 'chat.provenanceInputTokens')}:`),
    ).toBeNull();
  });

  it('shows the numbers in the reader locale, in a right-to-left language too', () => {
    activeLocale = Locale.AR;
    const { container } = render(
      <MessageTokenRows inputTokens={70_000} outputTokens={400} totals={totals} />,
    );

    expect(text(container)).toContain((700_000).toLocaleString(Locale.AR));
    expect(text(container)).toContain((70_000).toLocaleString(Locale.AR));
    expect(text(container)).toContain(getTranslation(Locale.AR, 'chat.provenanceRunNote'));
    // Not left in English.
    expect(text(container)).not.toMatch(/tokens|steps|request/iu);
  });

  it('keeps the plain two numbers for a message with no totals (old messages, one-step runs)', () => {
    activeLocale = Locale.EN;
    const { container } = render(
      <MessageTokenRows inputTokens={1_200} outputTokens={30} totals={null} />,
    );

    expect(text(container)).toContain(
      `${getTranslation(Locale.EN, 'chat.provenanceInputTokens')}: 1,200`,
    );
    expect(text(container)).toContain(
      `${getTranslation(Locale.EN, 'chat.provenanceOutputTokens')}: 30`,
    );
    expect(text(container)).not.toContain(getTranslation(Locale.EN, 'chat.provenanceRunNote'));
    expect(text(container)).not.toContain(getTranslation(Locale.EN, 'chat.provenanceRunSteps'));
  });

  it('shows nothing for a message that stored no token counts and no totals', () => {
    activeLocale = Locale.EN;
    const { container } = render(
      <MessageTokenRows inputTokens={null} outputTokens={null} totals={null} />,
    );
    expect(text(container)).toBe('');
  });

  it('says each step is a whole new send, in every one of the 13 locales', () => {
    for (const locale of Object.values(Locale)) {
      const note = getTranslation(locale, 'chat.provenanceRunNote');
      expect(note).not.toBe('chat.provenanceRunNote');
      if (locale !== Locale.EN) {
        expect(note).not.toBe(getTranslation(Locale.EN, 'chat.provenanceRunNote'));
      }
    }
  });
});
