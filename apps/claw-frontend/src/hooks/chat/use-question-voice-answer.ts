'use client';

import { useMutation } from '@tanstack/react-query';
import { useEffect } from 'react';

import { MEDIA_RECORDING_ERROR_MESSAGE_KEYS } from '@/constants/media-recording-copy.constants';
import { MediaRecordingKind } from '@/enums/media-recording-kind.enum';
import { useMediaRecorder } from '@/hooks/files/use-media-recorder';
import { useMediaRecordingConsent } from '@/hooks/files/use-media-recording-consent';
import { questionVoiceRepository } from '@/repositories/chat/question-voice.repository';
import type { UseQuestionVoiceAnswerReturn } from '@/types/question-set.types';

/**
 * One spoken answer: consent, record, read as text, hand the words to the field. Nothing is sent to the
 * chat here; the person reads the words and presses Send.
 */
export function useQuestionVoiceAnswer(
  onTranscript: (words: string) => void,
  onPending: (delta: number) => void,
): UseQuestionVoiceAnswerReturn {
  const transcription = useMutation({
    mutationFn: (file: File) => questionVoiceRepository.transcribe(file),
    onSuccess: ({ text }) => {
      if (text.trim() !== '') {
        onTranscript(text.trim());
      }
    },
  });
  const recorder = useMediaRecorder({ onRecorded: (file) => transcription.mutate(file) });
  const consent = useMediaRecordingConsent({ start: recorder.start });
  const isTranscribing = transcription.isPending;

  useEffect(() => {
    if (!isTranscribing) {
      return undefined;
    }
    onPending(1);
    return () => onPending(-1);
    // `onPending` is a new function on every render of the panel; only the pending state matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTranscribing]);

  const isEmpty = transcription.isSuccess && transcription.data.text.trim() === '';
  let errorKey: string | null =
    transcription.isError || isEmpty ? 'chatQuestions.voiceFailed' : null;
  if (recorder.error !== null) {
    errorKey = MEDIA_RECORDING_ERROR_MESSAGE_KEYS[recorder.error];
  }

  return {
    isRecording: recorder.isRecording,
    elapsedMs: recorder.elapsedMs,
    stream: recorder.stream,
    isTranscribing,
    errorKey,
    pendingKind: consent.pendingKind,
    ask: () => {
      transcription.reset();
      consent.request(MediaRecordingKind.Audio);
    },
    stop: recorder.stop,
    discard: recorder.cancel,
    confirm: consent.confirm,
    dismiss: consent.cancel,
    setConsentOpen: consent.setOpen,
    confirmRef: consent.confirmRef,
    focusConfirmOnOpen: consent.focusConfirmOnOpen,
  };
}
