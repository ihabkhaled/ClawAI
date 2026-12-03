import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MessageProvenance } from '@/components/chat/message-provenance';
import { RoutingBadge } from '@/components/chat/routing-badge';
import { MessageRole, RoutingMode } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { ChatMessage } from '@/types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(Locale.AR, key, params),
    locale: Locale.AR,
  }),
}));

const message = {
  id: 'msg-1',
  threadId: 'thread-1',
  role: MessageRole.ASSISTANT,
  content: 'Answer',
  provider: 'GEMINI',
  model: 'gemini-3',
  routingMode: RoutingMode.PRIVACY_FIRST,
  usedFallback: true,
  inputTokens: 1200,
  outputTokens: 30,
  latencyMs: 450,
  metadata: {
    progressSummary: [{ actorName: 'Claw' }],
    routeRoadmap: {
      routerModel: 'router-model',
      steps: [{ stage: 'execution' }, { stage: '__proto__', provider: 'x', model: 'y' }],
    },
  },
  createdAt: '2026-12-01T00:00:00.000Z',
} as unknown as ChatMessage;

const ENGLISH =
  /Provider|Model:|Router model|Route path|Progress summary|Latency|tokens|Estimated|Routing mode|Fallback|Yes|Privacy|Actor|Step|completed|unknown|execution|450ms/u;

describe('message details wording', () => {
  it('is fully in the reader language, with brand and model names kept', () => {
    const { container } = render(<MessageProvenance message={message} />);
    fireEvent.click(screen.getByRole('button'));

    const text = container.textContent ?? '';
    expect(text).not.toMatch(ENGLISH);
    expect(text).toContain('Google Gemini');
    expect(text).toContain(getTranslation(Locale.AR, 'codeLabels.routingModes.PRIVACY_FIRST'));
    // A stage the app does not know is shown as sent, not looked up on the prototype.
    expect(text).toContain('__proto__: x/y');
  });

  it('translates the routing badge', () => {
    render(<RoutingBadge mode={RoutingMode.LOW_LATENCY} />);

    expect(
      screen.getByText(getTranslation(Locale.AR, 'codeLabels.routingModes.LOW_LATENCY')),
    ).toBeInTheDocument();
  });
});
