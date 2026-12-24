'use client';

import { HighlightBlockerNotice } from '@/components/highlights/highlight-blocker-notice';
import { HighlightRightsField } from '@/components/highlights/highlight-rights-field';
import { HighlightScheduleFields } from '@/components/highlights/highlight-schedule-fields';
import { HighlightTermsNotice } from '@/components/highlights/highlight-terms-notice';
import { HighlightUploadFields } from '@/components/highlights/highlight-upload-fields';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HIGHLIGHT_SCHEDULE_PUBLIC_NOTE_ID } from '@/constants/highlight-schedule.constants';
import { HighlightEnumSection, HighlightPublishBlocker } from '@/enums/highlight.enum';
import { useHighlightPublishDialog } from '@/hooks/highlights/use-highlight-publish-dialog';
import type { HighlightPublishDialogProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** Upload one clip, or every ready clip, to the user's own YouTube channel. */
export function HighlightPublishDialog(props: HighlightPublishDialogProps): React.ReactElement {
  const dialog = useHighlightPublishDialog(props);
  const { t } = dialog;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {t(
              props.target.clipId === null
                ? 'highlights.publication.dialogAllTitle'
                : 'highlights.publication.dialogTitle',
            )}
          </DialogTitle>
          <DialogDescription>{t('highlights.publish.declarationsHint')}</DialogDescription>
        </DialogHeader>
        {dialog.youtube.isLoading ? (
          <p className="text-muted-foreground text-sm">{t('highlights.youtube.loading')}</p>
        ) : null}
        {dialog.aspects.length > 1 ? (
          <div className="space-y-1">
            <label htmlFor="highlight-publish-aspect" className="text-sm font-medium">
              {t('highlights.publication.aspectLabel')}
            </label>
            <Select
              name="highlight-publish-aspect"
              value={dialog.aspect ?? ''}
              onValueChange={(value) => {
                const next = dialog.aspects.find((aspect) => aspect === value);
                if (next !== undefined) {
                  dialog.setAspect(next);
                }
              }}
            >
              <SelectTrigger id="highlight-publish-aspect">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {dialog.aspects.map((aspect) => (
                  <SelectItem key={aspect} value={aspect}>
                    {t(highlightEnumKey(HighlightEnumSection.ASPECTS, aspect))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <HighlightScheduleFields schedule={dialog.schedule} t={t} />
        <HighlightUploadFields
          idPrefix="highlight-publish"
          isAutomatic={false}
          form={dialog.form}
          patch={dialog.patch}
          accounts={dialog.youtube.accounts}
          t={t}
          visibilityLockNoteId={
            dialog.schedule.isScheduled ? HIGHLIGHT_SCHEDULE_PUBLIC_NOTE_ID : undefined
          }
        />
        {dialog.needsRights ? (
          <HighlightRightsField
            id="highlight-publish-rights"
            checked={dialog.rightsAccepted}
            onChange={dialog.setRightsAccepted}
            t={t}
          />
        ) : null}
        <HighlightBlockerNotice
          blocker={
            dialog.youtube.isLoading && dialog.blocker === HighlightPublishBlocker.NO_ACCOUNT
              ? null
              : dialog.blocker
          }
          t={t}
        />
        {dialog.error === null ? null : (
          <p role="alert" className="text-destructive text-sm">
            {dialog.error}
          </p>
        )}
        <HighlightTermsNotice t={t} />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={dialog.submit}
            disabled={
              dialog.blocker !== null ||
              dialog.schedule.problem !== null ||
              dialog.aspect === null ||
              dialog.isSubmitting
            }
            isLoading={dialog.isSubmitting}
          >
            {t(
              dialog.schedule.isScheduled
                ? 'highlights.schedule.submit'
                : 'highlights.publication.submit',
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
