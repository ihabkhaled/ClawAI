'use client';

import { Loader2, Mic } from 'lucide-react';

import { MediaRecordingConsentDialog } from '@/components/chat/media-recording-consent-dialog';
import { RecordingSurface } from '@/components/chat/recording-surface';
import { Button } from '@/components/ui/button';
import { MediaRecordingKind } from '@/enums/media-recording-kind.enum';
import { useQuestionVoiceAnswer } from '@/hooks/chat/use-question-voice-answer';
import { useTranslation } from '@/lib/i18n';
import type { QuestionVoiceButtonProps } from '@/types/question-set.types';
import { isMediaRecordingSupported } from '@/utilities/media-recording.utility';

/** A microphone beside an answer field. A browser that cannot record shows nothing: typing still works. */
export function QuestionVoiceButton(props: QuestionVoiceButtonProps): React.ReactElement | null {
  return isMediaRecordingSupported() ? <SupportedQuestionVoiceButton {...props} /> : null;
}

function SupportedQuestionVoiceButton({
  label,
  disabled,
  onTranscript,
  onPending,
}: QuestionVoiceButtonProps): React.ReactElement {
  const { t } = useTranslation();
  const voice = useQuestionVoiceAnswer(onTranscript, onPending);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 w-9 shrink-0 px-0"
        aria-label={label}
        title={t('chatQuestions.voiceHint')}
        disabled={disabled || voice.isTranscribing}
        onClick={voice.ask}
      >
        {voice.isTranscribing ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Mic className="h-4 w-4" />
        )}
      </Button>
      <span role="status" className="text-muted-foreground text-xs">
        {voice.isTranscribing ? t('chatQuestions.transcribing') : null}
        {voice.errorKey === null ? null : (
          <span className="text-destructive">{t(voice.errorKey)}</span>
        )}
      </span>
      {voice.isRecording ? (
        <RecordingSurface
          kind={MediaRecordingKind.Audio}
          stream={voice.stream}
          elapsedMs={voice.elapsedMs}
          onStop={voice.stop}
          onSend={voice.stop}
          onCancel={voice.discard}
        />
      ) : null}
      <MediaRecordingConsentDialog
        kind={voice.pendingKind}
        onOpenChange={voice.setConsentOpen}
        onConfirm={voice.confirm}
        onCancel={voice.dismiss}
        confirmRef={voice.confirmRef}
        onOpenAutoFocus={voice.focusConfirmOnOpen}
      />
    </div>
  );
}
