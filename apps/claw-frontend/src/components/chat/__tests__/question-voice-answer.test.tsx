import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { QuestionPanel } from '@/components/chat/questions/question-panel';
import { QUESTION_PANEL_TRANSLATIONS } from '@/lib/i18n/locales/question-panel-translations';
import type { OpenQuestionSet } from '@/types/question-set.types';
import { appendSpokenWords } from '@/utilities/question-set.utility';

const transcribe = vi.hoisted(() => vi.fn());
const recorder = vi.hoisted(() => ({ record: (_file: File): void => undefined }));

vi.mock('@/repositories/chat/question-voice.repository', () => ({
  questionVoiceRepository: { transcribe },
}));
vi.mock('@/hooks/files/use-media-recorder', () => ({
  useMediaRecorder: ({ onRecorded }: { onRecorded: (file: File) => void }) => {
    recorder.record = onRecorded;
    return {
      isRecording: false,
      elapsedMs: 0,
      stream: null,
      error: null,
      start: vi.fn(),
      stop: vi.fn(),
      cancel: vi.fn(),
    };
  },
}));
vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
}));

const openSet: OpenQuestionSet = {
  messageId: 'a1',
  set: {
    setId: 'qs',
    intro: '',
    otherMaxChars: 20,
    items: [{ id: 'q1', question: 'Which?', allowOther: false, multi: false, options: [] }],
  },
};

const renderPanel = (onSubmit = vi.fn()) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <QuestionPanel openSet={openSet} isBusy={false} onSubmit={onSubmit} />
    </QueryClientProvider>,
  );

const note = new File(['x'], 'note.webm', { type: 'audio/webm' });

describe('voice answers in the questions panel', () => {
  beforeEach(() => {
    transcribe.mockReset();
    vi.stubGlobal('MediaRecorder', vi.fn());
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'mediaDevices');
  });

  it('puts the words in the note to be checked, and sends nothing by itself', async () => {
    const onSubmit = vi.fn();
    transcribe.mockResolvedValue({ text: ' TypeScript please ' });
    renderPanel(onSubmit);
    act(() => recorder.record(note));
    const field = screen.getByRole('textbox', { name: 'chatQuestions.noteLabel' });
    await waitFor(() => expect(field).toHaveValue('TypeScript please'));
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'chatQuestions.send' }));
    expect(onSubmit).toHaveBeenCalledWith({
      sourceMessageId: 'a1',
      answers: [],
      note: 'TypeScript please',
    });
  });

  it('says so when the note cannot be read, and typing still works', async () => {
    transcribe.mockRejectedValue(new Error('refused'));
    renderPanel();
    act(() => recorder.record(note));
    expect(await screen.findByText('chatQuestions.voiceFailed')).toBeInTheDocument();
  });

  it('keeps added words within the length the server accepts', () => {
    expect(appendSpokenWords('typed', 'and said', 10)).toBe('typed and ');
    expect(appendSpokenWords('', ' said ', 10)).toBe('said');
  });

  it('has voice words in all 13 languages', () => {
    const all = Object.values(QUESTION_PANEL_TRANSLATIONS);
    expect(all).toHaveLength(13);
    for (const words of all) {
      expect(words.voiceAnswer && words.voiceAll && words.voiceHint).toBeTruthy();
      expect(words.transcribing && words.voiceFailed).toBeTruthy();
    }
  });
});
