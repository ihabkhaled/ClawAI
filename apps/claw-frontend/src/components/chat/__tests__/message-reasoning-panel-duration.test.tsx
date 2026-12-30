import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MessageReasoningPanel } from '@/components/chat/message-reasoning-panel';
import { REASONING_DURATION_TRANSLATIONS } from '@/lib/i18n/locales/reasoning-duration-translations';
import type { ChatMessage } from '@/types';
import { getStoredReasoningSeconds } from '@/utilities/message-reasoning.utility';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string, params?: Record<string, number>) =>
      params === undefined ? key : `${key}:${String(params['count'])}`,
  }),
}));

const message = (metadata: Record<string, unknown>): ChatMessage =>
  ({
    id: 'm',
    threadId: 't',
    metadata,
  }) as ChatMessage;

describe('reasoning panel duration', () => {
  it('reads whole seconds and never zero', () => {
    expect(getStoredReasoningSeconds(message({ reasoningDurationMs: 6400 }))).toBe(6);
    expect(getStoredReasoningSeconds(message({ reasoningDurationMs: 200 }))).toBeNull();
    expect(getStoredReasoningSeconds(message({}))).toBeNull();
  });

  it('says how long when it was measured, and only the title when not', () => {
    const { rerender } = render(<MessageReasoningPanel reasoning="why" durationSeconds={1} />);
    expect(screen.getByText('reasoningDuration.thoughtFor.one:1')).toBeInTheDocument();

    rerender(<MessageReasoningPanel reasoning="why" durationSeconds={null} />);

    expect(screen.getByText('chat.reasoning.title')).toBeInTheDocument();
  });

  it('has every plural form in all 13 locales', () => {
    const locales = Object.values(REASONING_DURATION_TRANSLATIONS);
    expect(locales).toHaveLength(13);
    for (const { thoughtFor } of locales) {
      expect(Object.keys(thoughtFor)).toHaveLength(6);
      expect(thoughtFor.other).toContain('{count}');
    }
  });
});
