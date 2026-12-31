import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useExportThread } from '@/hooks/chat/use-export-thread';
import type { ChatMessage } from '@/types';
import { downloadMarkdownFile } from '@/utilities/markdown-export.utility';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/utilities/markdown-export.utility', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  downloadMarkdownFile: vi.fn(),
}));

function message(id: string, metadata: Record<string, unknown> | null): ChatMessage {
  return { id, role: 'ASSISTANT', content: `text ${id}`, metadata } as ChatMessage;
}

describe('useExportThread', () => {
  it('leaves out the replies the user did not pick', () => {
    const { result } = renderHook(() =>
      useExportThread('thread-1', 'Title', [
        message('plain', null),
        message('kept', { replyChoice: 'CHOSEN' }),
        message('unused', { replyChoice: 'NOT_CHOSEN' }),
      ]),
    );
    result.current.exportThread();
    const markdown = vi.mocked(downloadMarkdownFile).mock.calls[0]?.[1];
    expect(markdown).toContain('text plain');
    expect(markdown).toContain('text kept');
    expect(markdown).not.toContain('text unused');
    expect(markdown).toContain('2 messages');
  });
});
