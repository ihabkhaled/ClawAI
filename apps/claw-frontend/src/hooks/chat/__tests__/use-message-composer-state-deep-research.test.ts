import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '@/enums/research-mode.enum';
import type { DeepResearchSendCallback } from '@/types/deep-research-chat.types';

const guard = vi.hoisted(() => ({
  intercept: vi.fn(),
}));

vi.mock('@/hooks/research/use-deep-research-send-guard', () => ({
  useDeepResearchSendGuard: () => ({
    gate: null,
    isOpen: false,
    intercept: guard.intercept,
    confirm: vi.fn(),
    close: vi.fn(),
  }),
}));
vi.mock('@/hooks/files/use-composer-attachments', () => ({
  useComposerAttachments: () => ({ ingestFiles: vi.fn(), isUploading: false, progress: null }),
}));
vi.mock('@/hooks/chat/use-plugin-mention-options', () => ({ usePluginMentionOptions: () => [] }));
vi.mock('@/hooks/research/use-research-providers', () => ({
  useResearchProviders: () => ({ providers: [], isLoading: false }),
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const { useMessageComposerState } = await import('../use-message-composer-state');

describe('useMessageComposerState with Deep research', () => {
  const onSend = vi.fn();
  let held: DeepResearchSendCallback | null = null;

  beforeEach(() => {
    onSend.mockReset();
    held = null;
    guard.intercept.mockReset().mockImplementation((_research, send: DeepResearchSendCallback) => {
      held = send;
      return true;
    });
  });

  const start = (threadId: string) => {
    const hook = renderHook(() =>
      useMessageComposerState({ onSend, isPending: false, selectedModel: null, threadId }),
    );
    act(() => hook.result.current.handleValueChange('How is lithium recovered?'));
    act(() => hook.result.current.setResearch({ mode: ResearchMode.DEEP }));
    return hook;
  };

  it('holds the send and keeps the draft until the guard lets it go', () => {
    const { result } = start('deep-1');
    let sent = true;
    act(() => {
      sent = result.current.submit() ?? false;
    });
    expect(sent).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
    expect(result.current.content).toBe('How is lithium recovered?');
  });

  it('sends with the price the user agreed to and one request id, then returns to AUTO', () => {
    const { result } = start('deep-2');
    act(() => {
      result.current.submit();
    });
    act(() => held?.(1_000_000));
    expect(onSend).toHaveBeenCalledTimes(1);
    const research = onSend.mock.calls[0]?.[3] as Record<string, unknown>;
    expect(research).toMatchObject({
      mode: ResearchMode.DEEP,
      confirmedPaid: true,
      confirmedPriceMicroUsd: 1_000_000,
    });
    expect(typeof research['clientRequestId']).toBe('string');
    expect(result.current.content).toBe('');
    expect(result.current.research.mode).not.toBe(ResearchMode.DEEP);
  });

  it('sends an included job with a request id and no payment fields', () => {
    const { result } = start('deep-3');
    act(() => {
      result.current.submit();
    });
    act(() => held?.(null));
    const research = onSend.mock.calls[0]?.[3] as Record<string, unknown>;
    expect(research['confirmedPaid']).toBeUndefined();
    expect(research['confirmedPriceMicroUsd']).toBeUndefined();
    expect(typeof research['clientRequestId']).toBe('string');
  });
});
