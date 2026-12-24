'use client';

import { HighlightRightsField } from '@/components/highlights/highlight-rights-field';
import { HighlightTiktokAccountFields } from '@/components/highlights/highlight-tiktok-account-fields';
import { HighlightTiktokClipFields } from '@/components/highlights/highlight-tiktok-clip-fields';
import { HighlightTiktokConsent } from '@/components/highlights/highlight-tiktok-consent';
import { HighlightTiktokDisclosureFields } from '@/components/highlights/highlight-tiktok-disclosure-fields';
import { HighlightTiktokPostSettings } from '@/components/highlights/highlight-tiktok-post-settings';
import { HighlightTiktokScheduleFields } from '@/components/highlights/highlight-tiktok-schedule-fields';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useHighlightTiktokDialog } from '@/hooks/highlights/use-highlight-tiktok-dialog';
import type { HighlightTiktokDialogProps } from '@/types/highlight-tiktok.types';

/** Post one clip, or every ready clip, to the user's own TikTok account. */
export function HighlightTiktokDialog(props: HighlightTiktokDialogProps): React.ReactElement {
  const dialog = useHighlightTiktokDialog(props);
  const { t } = dialog;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t(
              props.target.clipId === null
                ? 'highlights.tiktok.dialogAllTitle'
                : 'highlights.tiktok.dialogTitle',
            )}
          </DialogTitle>
          <DialogDescription>{t('highlights.tiktok.dialogDescription')}</DialogDescription>
        </DialogHeader>
        <HighlightTiktokAccountFields dialog={dialog} />
        {dialog.creator === null ? null : (
          <>
            <HighlightTiktokClipFields dialog={dialog} />
            <HighlightTiktokPostSettings dialog={dialog} />
            <HighlightTiktokDisclosureFields dialog={dialog} />
            <HighlightTiktokScheduleFields dialog={dialog} />
            <div className="text-muted-foreground space-y-1 text-xs">
              <p>{t('highlights.tiktok.processingNote')}</p>
              <p>{t('highlights.tiktok.deleteNote')}</p>
            </div>
            {dialog.needsRights ? (
              <HighlightRightsField
                id="highlight-tiktok-rights"
                checked={dialog.rightsAccepted}
                onChange={dialog.setRightsAccepted}
                t={t}
              />
            ) : null}
            <HighlightTiktokConsent
              id="highlight-tiktok-consent"
              branded={dialog.form.disclosure.isOn && dialog.form.disclosure.brandedContent}
              checked={dialog.consentAccepted}
              onChange={dialog.setConsentAccepted}
              t={t}
            />
            {dialog.blocker === null ? null : (
              <p role="status" className="text-muted-foreground text-sm">
                {t(`highlights.tiktok.${dialog.blocker}`)}
              </p>
            )}
          </>
        )}
        {dialog.error === null ? null : (
          <p role="alert" className="text-destructive text-sm">
            {dialog.error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={dialog.submit}
            disabled={!dialog.canSubmit}
            isLoading={dialog.isSubmitting}
          >
            {t(
              dialog.schedule.isScheduled
                ? 'highlights.tiktok.submitSchedule'
                : 'highlights.tiktok.submit',
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
