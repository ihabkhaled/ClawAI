import { Check, EyeOff, ShieldAlert } from 'lucide-react';
import type { ReactElement } from 'react';

import { ThreadErrorNotice } from '@/components/threads/thread-error-notice';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { THREAD_SAFETY_KIND_KEYS } from '@/constants/thread-safety.constants';
import { ThreadSafetyAction } from '@/enums/thread-safety-action.enum';
import { useThreadSafetyResolution } from '@/hooks/threads/use-thread-safety-resolution';
import type { ThreadSafetyBlockNoticeProps } from '@/types/thread-publication.types';
import { resolveThreadErrorMessage } from '@/utilities/thread-error-message.utility';

/**
 * Shown when the sensitive-details scan blocked the newest text: names each flagged passage
 * (secrets and card numbers arrive already masked) and lets the owner hide them, keep the ones
 * that may be published after an explicit confirmation, or edit the text.
 */
export function ThreadSafetyBlockNotice({
  publicationId,
  block,
}: ThreadSafetyBlockNoticeProps): ReactElement {
  const { t, acknowledged, setAcknowledged, resolve } = useThreadSafetyResolution(publicationId);
  const consentId = `thread-safety-consent-${publicationId}`;
  return (
    <div
      className="border-destructive/50 bg-destructive/5 flex flex-col gap-3 rounded-md border p-4"
      data-testid="thread-safety-block"
    >
      <div role="alert" className="flex flex-col gap-2">
        <p className="flex items-center gap-2 font-medium">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          {t('chat.threadFixSafetyTitle')}
        </p>
        <p className="text-sm">{t('chat.threadFixSafetyHint')}</p>
        <ul className="flex flex-col gap-2 text-sm">
          {block.findings.map((finding, index) => (
            <li key={`${finding.kind}-${String(index)}`} className="flex flex-col gap-1">
              <span className="font-medium">{t(THREAD_SAFETY_KIND_KEYS[finding.kind])}</span>
              <q dir="auto" className="bg-muted/40 rounded px-2 py-1 font-mono break-words">
                {finding.excerpt}
              </q>
            </li>
          ))}
        </ul>
      </div>
      {block.canRedact ? (
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            disabled={resolve.isPending}
            onClick={() => resolve.mutate(ThreadSafetyAction.Redact)}
            className="h-auto min-h-11 w-full whitespace-normal sm:w-fit"
          >
            <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t('chat.threadFixSafetyHide')}
          </Button>
          <p className="text-muted-foreground text-xs">{t('chat.threadFixSafetyHideHint')}</p>
        </div>
      ) : null}
      {block.canConsent ? (
        <div className="border-border flex flex-col gap-2 border-t pt-3">
          <div className="flex items-start gap-2 text-sm">
            <Checkbox
              id={consentId}
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
              className="mt-0.5"
            />
            <label htmlFor={consentId}>{t('chat.threadFixSafetyConsent')}</label>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!acknowledged || resolve.isPending}
            onClick={() => resolve.mutate(ThreadSafetyAction.Consent)}
            className="h-auto min-h-11 w-full whitespace-normal sm:w-fit"
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t('chat.threadFixSafetyKeep')}
          </Button>
        </div>
      ) : null}
      {resolve.isError ? (
        <ThreadErrorNotice message={resolveThreadErrorMessage(resolve.error)} />
      ) : null}
    </div>
  );
}
