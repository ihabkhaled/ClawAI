import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MessageProvenance } from '@/components/chat/message-provenance';
import { MessageRole } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { ChatMessage } from '@/types';
import { estimateCost } from '@/utilities';

let activeLocale: Locale = Locale.EN;

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(activeLocale, key, params),
    locale: activeLocale,
  }),
}));

function answer(metadata: Record<string, unknown> | null): ChatMessage {
  return {
    id: 'msg-1',
    threadId: 'thread-1',
    role: MessageRole.ASSISTANT,
    content: 'Done.',
    provider: null,
    model: null,
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: 70_000,
    outputTokens: 400,
    feedback: null,
    latencyMs: null,
    metadata,
    createdAt: '2026-12-23T00:00:00.000Z',
  } as ChatMessage;
}

const open = (message: ChatMessage): string => {
  const { container } = render(<MessageProvenance message={message} />);
  fireEvent.click(screen.getByRole('button'));
  return container.textContent ?? '';
};

describe('MessageProvenance run totals', () => {
  it('shows the whole request next to the last step for an agent run of several steps', () => {
    activeLocale = Locale.EN;
    const text = open(
      answer({
        runtimeV2: {
          runId: 'run-1',
          generation: 'gen-1',
          runTotals: { steps: 7, inputTokens: 700_000, outputTokens: 2_400 },
        },
      }),
    );

    expect(text).toContain('700,000');
    expect(text).toContain('70,000');
    expect(text).toContain(getTranslation(Locale.EN, 'chat.provenanceRunNote'));
  });

  it('estimates the cost from the whole run, not from the last step', () => {
    activeLocale = Locale.EN;
    const counts = { steps: 7, inputTokens: 700_000, outputTokens: 2_400 };
    const text = open({
      ...answer({ runtimeV2: { runTotals: counts } }),
      provider: 'ANTHROPIC',
    } as ChatMessage);

    const whole = estimateCost('ANTHROPIC', counts.inputTokens, counts.outputTokens);
    expect(whole).not.toBeNull();
    expect(whole).not.toBe(estimateCost('ANTHROPIC', 70_000, 400));
    expect(text).toContain(String(whole));
  });

  it('is unchanged for an old message with no totals', () => {
    activeLocale = Locale.EN;
    const text = open(answer({ runtimeV2: { runId: 'run-1', generation: 'gen-1' } }));

    expect(text).toContain(`${getTranslation(Locale.EN, 'chat.provenanceInputTokens')}: 70,000`);
    expect(text).not.toContain(getTranslation(Locale.EN, 'chat.provenanceRunNote'));
  });

  it('reads right to left in Arabic with Arabic digits', () => {
    activeLocale = Locale.AR;
    const text = open(
      answer({ runtimeV2: { runTotals: { steps: 3, inputTokens: 210_000, outputTokens: 900 } } }),
    );

    expect(text).toContain((210_000).toLocaleString(Locale.AR));
    expect(text).toContain(getTranslation(Locale.AR, 'chat.provenanceRunNote'));
  });
});
