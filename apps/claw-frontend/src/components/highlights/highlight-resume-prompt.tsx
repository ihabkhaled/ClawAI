'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { HIGHLIGHT_UPLOAD_ACCEPT } from '@/constants/highlight-upload.constants';
import { useHighlightResumePrompt } from '@/hooks/highlights/use-highlight-resume-prompt';
import { useTranslation } from '@/lib/i18n';

/**
 * Asked once when the portal opens with an unfinished upload: continue it, later (the widget stays),
 * or discard it. Closing the dialog means later.
 */
export function HighlightResumePrompt(): React.ReactElement {
  const { t } = useTranslation();
  const prompt = useHighlightResumePrompt(t);
  return (
    <>
      <input
        ref={prompt.inputRef}
        type="file"
        accept={HIGHLIGHT_UPLOAD_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="highlight-resume-input"
        onChange={(event) => {
          prompt.onPicked(event.target.files);
          event.target.value = '';
        }}
      />
      <Dialog
        open={prompt.isOpen}
        onOpenChange={(isOpen) => (isOpen ? undefined : prompt.onLater())}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">{prompt.title}</DialogTitle>
            <DialogDescription>
              {t('highlights.upload.promptBody')} {prompt.keptText}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="destructive" onClick={prompt.onDiscard}>
              {t('highlights.upload.discard')}
            </Button>
            <Button type="button" variant="outline" onClick={prompt.onLater}>
              {t('highlights.upload.later')}
            </Button>
            <Button type="button" onClick={prompt.onContinue}>
              {t('highlights.upload.continue')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
