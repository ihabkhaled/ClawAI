import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DEEP_RESEARCH_DISCLOSURE_CATEGORY_KEYS } from '@/constants/deep-research.constants';
import type { DeepResearchDisclosureDialogProps } from '@/types/deep-research-disclosure.types';

/**
 * The warning before a flagged question leaves for outside services. Processing only: sharing a report is a
 * separate choice. Closing it or pressing Edit sends nothing.
 */
export function DeepResearchDisclosureDialog({
  t,
  locale,
  disclosure,
}: DeepResearchDisclosureDialogProps): React.ReactElement | null {
  const { check } = disclosure;
  if (check === null) {
    return null;
  }
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : disclosure.close())}>
      <DialogContent className="sm:max-w-md" data-testid="deep-disclosure">
        <DialogHeader>
          <DialogTitle>{t('deepResearch.disclosure.title')}</DialogTitle>
          <DialogDescription>{t('deepResearch.disclosure.intro')}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {check.findings.map((finding) => (
            <li key={`${finding.category}:${finding.excerpt}`}>
              {t(DEEP_RESEARCH_DISCLOSURE_CATEGORY_KEYS[finding.category])}{' '}
              <bdi className="text-muted-foreground">{finding.excerpt}</bdi>
            </li>
          ))}
        </ul>
        <p className="text-sm">{t('deepResearch.disclosure.recipients')}</p>
        <p className="text-muted-foreground text-xs">{t('deepResearch.disclosure.limits')}</p>
        {check.sendAsWrittenAllowed ? null : (
          <p role="alert" className="text-destructive text-sm" data-testid="deep-disclosure-secret">
            {t('deepResearch.disclosure.credential')}
          </p>
        )}
        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="ghost" onClick={disclosure.close}>
            {t('deepResearch.disclosure.edit')}
          </Button>
          {disclosure.canRemove === false ? null : (
            <Button
              type="button"
              variant="outline"
              data-testid="deep-disclosure-remove"
              onClick={disclosure.remove}
            >
              {t('deepResearch.disclosure.remove')}
            </Button>
          )}
          {check.sendAsWrittenAllowed ? (
            <Button
              type="button"
              data-testid="deep-disclosure-send"
              onClick={() => disclosure.authorize(locale)}
            >
              {t('deepResearch.disclosure.send')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
