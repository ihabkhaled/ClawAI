import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDeepResearchVoice } from '@/hooks/research/use-deep-research-voice';
import type { DeepResearchVoiceStartProps } from '@/types/deep-research-disclosure.types';

/** The microphone of the start form: a warning first, then a recording that only fills the question. */
export function DeepResearchVoiceStart({
  t,
  onTranscript,
}: DeepResearchVoiceStartProps): React.ReactElement | null {
  const voice = useDeepResearchVoice(onTranscript);
  if (!voice.isSupported) {
    return null;
  }
  return (
    <div className="flex flex-col items-start gap-2" data-testid="deep-voice">
      {voice.isRecording ? (
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className="text-sm">
            {t('deepResearch.voice.recording')}
          </span>
          <Button type="button" size="sm" onClick={voice.stop}>
            {t('deepResearch.voice.stop')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={voice.discard}>
            {t('deepResearch.voice.discard')}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="deep-voice-start"
          disabled={voice.isTranscribing}
          onClick={voice.ask}
        >
          {t(
            voice.isTranscribing ? 'deepResearch.voice.transcribing' : 'deepResearch.voice.button',
          )}
        </Button>
      )}
      {voice.added ? (
        <p role="status" className="text-muted-foreground text-xs">
          {t('deepResearch.voice.added')}
        </p>
      ) : null}
      {voice.errorKey === null ? null : (
        <p role="alert" className="text-destructive text-xs">
          {t(voice.errorKey)}
        </p>
      )}
      {voice.warningOpen ? (
        <Dialog open onOpenChange={(open) => (open ? undefined : voice.dismiss())}>
          <DialogContent className="sm:max-w-md" data-testid="deep-voice-warning">
            <DialogHeader>
              <DialogTitle>{t('deepResearch.voice.title')}</DialogTitle>
              <DialogDescription>{t('deepResearch.voice.leaves')}</DialogDescription>
            </DialogHeader>
            <ul className="text-muted-foreground list-disc space-y-2 ps-5 text-sm">
              <li>{t('deepResearch.voice.cost')}</li>
              <li>{t('deepResearch.voice.review')}</li>
            </ul>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={voice.dismiss}>
                {t('deepResearch.voice.cancel')}
              </Button>
              <Button type="button" data-testid="deep-voice-confirm" onClick={voice.confirm}>
                {t('deepResearch.voice.confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
