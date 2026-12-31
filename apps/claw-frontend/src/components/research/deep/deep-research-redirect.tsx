import type { ReactElement } from 'react';

import { DeepResearchDisclosureDialog } from '@/components/research/deep/deep-research-disclosure-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DEEP_RESEARCH_FOCUS_MAX } from '@/constants/deep-research.constants';
import { useDeepResearchRedirect } from '@/hooks/research/use-deep-research-redirect';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchRedirectProps } from '@/types/deep-research-owner-pause.types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { deepMoneyViewOf } from '@/utilities/deep-research-money.utility';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/** Points the rest of a paused job at something else, after showing what it still has. */
export function DeepResearchRedirect({
  job,
  remaining,
  pauseRef,
}: DeepResearchRedirectProps): ReactElement {
  const { t, locale } = useTranslation();
  const redirect = useDeepResearchRedirect({ job, pauseRef });
  const money = deepMoneyViewOf(job.money);
  const count = new Intl.NumberFormat(locale);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => redirect.setOpen(true)}>
        {t('deepResearchJobs.ownerPause.redirect.open')}
      </Button>
      <Dialog open={redirect.open} onOpenChange={redirect.setOpen}>
        <DialogContent className="sm:max-w-md" data-testid="deep-research-redirect">
          <DialogHeader>
            <DialogTitle>{t('deepResearchJobs.ownerPause.redirect.title')}</DialogTitle>
            <DialogDescription>{t('deepResearchJobs.ownerPause.redirect.body')}</DialogDescription>
          </DialogHeader>
          <label htmlFor="deep-redirect-focus" className="flex flex-col gap-1 text-sm font-medium">
            {t('deepResearchJobs.ownerPause.redirect.label')}
            <Input
              id="deep-redirect-focus"
              name="deep-redirect-focus"
              maxLength={DEEP_RESEARCH_FOCUS_MAX}
              dir={textFieldDirection(redirect.focus)}
              value={redirect.focus}
              onChange={(event) => redirect.setFocus(event.target.value)}
            />
          </label>
          <p className="text-muted-foreground text-sm">
            {t('deepResearchJobs.ownerPause.redirect.remaining', {
              searches: count.format(remaining.searches),
              pages: count.format(remaining.pages),
              minutes: count.format(remaining.minutes),
            })}{' '}
            {money === null
              ? null
              : t('deepResearchJobs.ownerPause.redirect.money', {
                  left: formatMicroUsd(money.leftMicroUsd, locale),
                })}
          </p>
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="ghost" onClick={() => redirect.setOpen(false)}>
              {t('deepResearchJobs.ownerPause.redirect.keep')}
            </Button>
            <Button
              type="button"
              onClick={redirect.send}
              disabled={!redirect.canSend}
              isLoading={redirect.isSending}
            >
              {t('deepResearchJobs.ownerPause.redirect.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DeepResearchDisclosureDialog t={t} locale={locale} disclosure={redirect.disclosure} />
    </>
  );
}
