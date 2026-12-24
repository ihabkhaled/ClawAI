'use client';

import { Send } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { FileSendChannel } from '@/enums/file-send-channel.enum';
import { FileSendStep } from '@/enums/file-send-step.enum';
import { useFileSendCard } from '@/hooks/chat/use-file-send-card';
import { useTranslation } from '@/lib/i18n';
import type { FileSendCardProps } from '@/types/file-studio.types';
import { displayFileName, formatFileSizeForLocale } from '@/utilities/file-card.utility';
import { safeWebLink } from '@/utilities/file-send.utility';
import { focusWhenShown } from '@/utilities/focus-when-shown.utility';

/** "Email me this file" or "save it to my Drive": shows where it goes, then waits for the user's click. */
export function FileSendCard({ request }: FileSendCardProps): React.ReactElement {
  const { t, locale } = useTranslation();
  const card = useFileSendCard(request);
  const isEmail = request.channel === FileSendChannel.EMAIL;
  const title = t(`chat.fileCard.send.${isEmail ? 'titleEmail' : 'titleDrive'}`);
  const link = safeWebLink(card.outcome?.url ?? null);
  if (card.step === FileSendStep.CANCELLED) {
    return (
      <p ref={focusWhenShown} tabIndex={-1} role="status">
        {t('chat.fileCard.send.cancelled')}
      </p>
    );
  }
  if (card.outcome !== null) {
    return (
      <p
        ref={card.isJustSent ? focusWhenShown : null}
        tabIndex={-1}
        role="status"
        className="[overflow-wrap:anywhere]"
        data-testid="file-send-done"
      >
        {t(`chat.fileCard.send.${isEmail ? 'sentEmail' : 'sentDrive'}`, {
          destination: card.outcome.destination,
        })}{' '}
        {link === null ? null : (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2"
          >
            {t('chat.fileCard.send.open')}
          </a>
        )}
      </p>
    );
  }
  return (
    <section
      aria-label={title}
      className="border-border flex min-w-0 flex-col gap-3 rounded-xl border p-4"
      data-testid="file-send-card"
    >
      <div className="flex items-start gap-2">
        <Send className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-medium">{title}</p>
          {card.preview === null && request.filename !== undefined ? (
            <p className="text-sm">
              <bdi>{displayFileName(request.filename)}</bdi>
            </p>
          ) : null}
          {card.preview === null ? null : (
            <div data-testid="file-send-preview">
              <p className="text-sm">
                <bdi>{displayFileName(card.preview.filename)}</bdi>{' '}
                <bdi className="text-muted-foreground text-xs">
                  {formatFileSizeForLocale(card.preview.sizeBytes, locale)}
                </bdi>
              </p>
              <p className="text-muted-foreground text-xs">
                {t('chat.fileCard.send.destination', { destination: card.preview.destination })}
              </p>
              {card.preview.platformMedia === true ? (
                <p className="mt-1 text-xs" data-testid="file-send-platform-note">
                  {t('chat.fileCard.send.platformNote')}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>
      {card.errorText === null ? null : (
        <p className="text-destructive text-xs dark:text-red-400" role="alert">
          {card.errorText}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11"
          disabled={card.isPending}
          onClick={card.cancel}
          data-testid="file-send-cancel"
        >
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          className="touch:min-h-11"
          isLoading={card.isPending}
          onClick={card.step === FileSendStep.CONFIRM ? card.confirm : card.check}
          data-testid="file-send-next"
        >
          {t(`chat.fileCard.send.${card.step === FileSendStep.CONFIRM ? 'confirm' : 'check'}`)}
        </Button>
      </div>
    </section>
  );
}
