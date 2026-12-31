import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useDeepResearchForm } from '@/hooks/research/use-deep-research-form';
import { useDeepResearchVoice } from '@/hooks/research/use-deep-research-voice';

const startMock = vi.hoisted(() => vi.fn());
const checkMock = vi.hoisted(() => vi.fn());
const transcribeMock = vi.hoisted(() => vi.fn());
const recorderStart = vi.hoisted(() => vi.fn());
const recorded = vi.hoisted(() => ({ emit: (_file: File): void => {} }));

vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: {
    start: startMock,
    quote: vi.fn(async () => ({ quote: null, reason: null })),
    checkDisclosure: checkMock,
    transcribe: transcribeMock,
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/files/use-media-recorder', () => ({
  useMediaRecorder: ({ onRecorded }: { onRecorded: (file: File) => void }) => {
    recorded.emit = onRecorded;
    return {
      start: recorderStart,
      stop: vi.fn(),
      cancel: vi.fn(),
      isRecording: false,
      isSupported: true,
      error: null,
    };
  },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const clean = {
  findings: [],
  revision: 'r0',
  recipients: [],
  sendAsWrittenAllowed: true,
  redacted: { topic: 'x', questions: [], focus: null },
};
const flagged = {
  ...clean,
  revision: 'r1',
  findings: [{ category: 'PERSONAL', excerpt: 'ja…' }],
  redacted: { topic: 'Who owns [removed]?', questions: [], focus: null },
};

const setup = () => {
  const hook = renderHook(() => useDeepResearchForm(10, null, false, true), { wrapper });
  act(() => hook.result.current.change({ topic: 'Who owns this address?' }));
  return hook;
};

describe('the privacy step of the start form', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    startMock.mockResolvedValue({});
  });

  it('starts at once when nothing is flagged', async () => {
    checkMock.mockResolvedValue(clean);
    const { result } = setup();
    act(() => result.current.submit());
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(startMock.mock.calls[0]?.[0]).not.toHaveProperty('disclosureConsent');
  });

  it('starts nothing until the person authorizes, then sends the revision', async () => {
    checkMock.mockResolvedValue(flagged);
    const { result } = setup();
    act(() => result.current.submit());
    await waitFor(() => expect(result.current.disclosure.check).not.toBeNull());
    expect(startMock).not.toHaveBeenCalled();
    act(() => result.current.disclosure.authorize('ar'));
    await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    expect(startMock.mock.calls[0]?.[0]).toMatchObject({
      disclosureConsent: { revision: 'r1', locale: 'ar' },
    });
  });

  it('removes the details from the form without starting', async () => {
    checkMock.mockResolvedValue(flagged);
    const { result } = setup();
    act(() => result.current.submit());
    await waitFor(() => expect(result.current.disclosure.check).not.toBeNull());
    act(() => result.current.disclosure.remove());
    expect(result.current.draft.topic).toBe('Who owns [removed]?');
    expect(result.current.disclosure.check).toBeNull();
    expect(startMock).not.toHaveBeenCalled();
  });

  it('starts nothing when the check cannot be made', async () => {
    checkMock.mockRejectedValue(new Error('down'));
    const { result } = setup();
    act(() => result.current.submit());
    await waitFor(() => expect(result.current.errorKey).not.toBeNull());
    expect(startMock).not.toHaveBeenCalled();
  });
});

describe('starting a research by voice', () => {
  beforeEach(() => vi.clearAllMocks());

  it('records nothing before the warning is agreed to', () => {
    const { result } = renderHook(() => useDeepResearchVoice(vi.fn()), { wrapper });
    act(() => result.current.ask());
    expect(result.current.warningOpen).toBe(true);
    expect(recorderStart).not.toHaveBeenCalled();
    act(() => result.current.dismiss());
    expect(recorderStart).not.toHaveBeenCalled();
    expect(transcribeMock).not.toHaveBeenCalled();
  });

  it('hands the words to the form and starts nothing', async () => {
    transcribeMock.mockResolvedValue({ text: ' how are batteries recycled ' });
    const onTranscript = vi.fn();
    const { result } = renderHook(() => useDeepResearchVoice(onTranscript), { wrapper });
    act(() => result.current.ask());
    act(() => result.current.confirm());
    expect(recorderStart).toHaveBeenCalledTimes(1);
    act(() => recorded.emit(new File(['a'], 'note.webm', { type: 'audio/webm' })));
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('how are batteries recycled'));
    expect(startMock).not.toHaveBeenCalled();
  });
});
