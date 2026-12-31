import { describe, expect, it } from 'vitest';

import { MessageRole } from '@/enums';
import type { ChatMessage } from '@/types';
import { isVisibleTranscriptMessage } from '@/utilities/transcript-visibility.utility';

function withMetadata(metadata: ChatMessage['metadata']): ChatMessage {
  return {
    id: 'm',
    threadId: 't',
    role: MessageRole.TOOL,
    content: '',
    provider: null,
    model: null,
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: null,
    outputTokens: null,
    feedback: null,
    latencyMs: null,
    metadata,
    createdAt: '2026-12-29T00:00:00.000Z',
  };
}

describe('isVisibleTranscriptMessage', () => {
  it('hides only a row marked transcriptHidden true', () => {
    expect(isVisibleTranscriptMessage(withMetadata({ transcriptHidden: true }))).toBe(false);
  });

  it.each([null, {}, { transcriptHidden: false }, { transcriptHidden: 'true' }])(
    'shows a row with metadata %o',
    (metadata) => {
      expect(isVisibleTranscriptMessage(withMetadata(metadata))).toBe(true);
    },
  );
});
