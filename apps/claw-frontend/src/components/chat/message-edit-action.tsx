'use client';

import { Pencil } from 'lucide-react';

import { DeepResearchDisclosureDialogLazy } from '@/components/research/deep/deep-research-disclosure-dialog.lazy';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useMessageEdit } from '@/hooks/chat/use-message-edit';
import { useTranslation } from '@/lib/i18n';
import type { MessageEditActionProps } from '@/types';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/**
 * Edits a prompt and runs the thread again from it.
 *
 * A dialog rather than an inline field, because the consequence does not fit on
 * a button: the server deletes every message below this one, since those were
 * answers to a question that will no longer exist. The warning belongs where
 * the person is about to commit, not in a toast afterwards.
 */
export function MessageEditAction({
  messageId,
  threadId,
  content,
  onRerunStarted,
}: MessageEditActionProps): React.ReactElement {
  const { t, locale } = useTranslation();
  const edit = useMessageEdit(messageId, content, threadId, onRerunStarted);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={edit.open}
        aria-label={t('chat.edit.action')}
        title={t('chat.edit.action')}
        className="text-muted-foreground h-7 w-7"
      >
        <Pencil className="h-3.5 w-3.5" />
      </Button>

      <Dialog open={edit.isOpen} onOpenChange={edit.close}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('chat.edit.title')}</DialogTitle>
            <DialogDescription>{t('chat.edit.warning')}</DialogDescription>
          </DialogHeader>

          <Textarea
            value={edit.draft}
            dir={textFieldDirection(edit.draft)}
            onChange={(event) => edit.setDraft(event.target.value)}
            aria-label={t('chat.edit.title')}
            rows={8}
          />
          <p className="text-muted-foreground text-xs">{t('chat.edit.branchHint')}</p>

          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={edit.close}>
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={edit.saveAsBranch}
              disabled={edit.draft.trim().length === 0 || edit.isBranching}
            >
              {t('chat.edit.inBranch')}
            </Button>
            <Button type="button" onClick={edit.save} disabled={!edit.canSave || edit.isPending}>
              {edit.isPending ? t('chat.edit.saving') : t('chat.edit.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {edit.disclosure.check === null ? null : (
        <DeepResearchDisclosureDialogLazy t={t} locale={locale} disclosure={edit.disclosure} />
      )}
    </>
  );
}
