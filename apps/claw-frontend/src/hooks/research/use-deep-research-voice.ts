import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { MediaRecordingKind } from '@/enums/media-recording-kind.enum';
import { useMediaRecorder } from '@/hooks/files/use-media-recorder';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import type { UseDeepResearchVoiceReturn } from '@/types/deep-research-disclosure.types';

/**
 * A research started by voice. Nothing is recorded before the warning is agreed to (the audio leaves ClawAI and
 * reading it is charged), and the words only fill the question: the person reads them and presses Start.
 */
export function useDeepResearchVoice(
  onTranscript: (text: string) => void,
): UseDeepResearchVoiceReturn {
  const [warningOpen, setWarningOpen] = useState(false);
  const transcription = useMutation({
    mutationFn: (file: File) => deepResearchRepository.transcribe(file),
    onSuccess: ({ text }) => {
      const words = text.trim();
      if (words !== '') {
        onTranscript(words);
      }
    },
  });
  const recorder = useMediaRecorder({ onRecorded: (file) => transcription.mutate(file) });
  const emptyAnswer = transcription.isSuccess && transcription.data.text.trim() === '';
  const failed = transcription.isError || emptyAnswer;
  let errorKey: string | null = failed ? 'deepResearch.voice.failed' : null;
  if (recorder.error !== null) {
    errorKey = 'deepResearch.voice.micFailed';
  }
  return {
    isSupported: recorder.isSupported,
    warningOpen,
    isRecording: recorder.isRecording,
    isTranscribing: transcription.isPending,
    added: transcription.isSuccess && !emptyAnswer,
    errorKey,
    ask: () => setWarningOpen(true),
    confirm: () => {
      setWarningOpen(false);
      transcription.reset();
      void recorder.start(MediaRecordingKind.Audio);
    },
    dismiss: () => setWarningOpen(false),
    stop: recorder.stop,
    discard: recorder.cancel,
  };
}
