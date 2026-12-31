'use client';

import { PublicShareUrlField } from '@/components/chat-shares/public-share-url-field';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DEEP_SHARE_LIFETIME_OPTIONS } from '@/constants/deep-research-share.constants';
import { useDeepResearchShare } from '@/hooks/research/use-deep-research-share';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchShareDialogProps } from '@/types/deep-research-share.types';

/** Make, replace, copy and stop the private link of one job. */
export function DeepResearchSharePanel({
  t,
  jobId,
}: DeepResearchShareDialogProps): React.ReactElement {
  const share = useDeepResearchShare(jobId);
  const { locale } = useTranslation();
  const isActive = share.status?.active === true;
  const end = share.status?.expiresAt ?? null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-muted-foreground text-sm">{t('deepResearchShare.warning')}</p>
      {share.status === null ? null : (
        <p className="text-sm" role="status" data-testid="deep-share-status">
          {isActive && end !== null
            ? t('deepResearchShare.activeUntil', {
                date: new Intl.DateTimeFormat(locale, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(end)),
              })
            : t(isActive ? 'deepResearchShare.active' : 'deepResearchShare.inactive')}
        </p>
      )}
      {isActive ? (
        <p className="text-muted-foreground text-sm">{t('deepResearchShare.savePublishes')}</p>
      ) : null}
      {share.url === null ? null : (
        <>
          <PublicShareUrlField
            label={t('deepResearchShare.linkLabel')}
            url={share.url}
            copyLabel={t('deepResearchShare.copy')}
            copiedLabel={t('deepResearchShare.copied')}
            openLabel={t('deepResearchShare.open')}
            isCopied={share.isCopied}
            onCopy={share.copy}
          />
          <p className="text-muted-foreground text-xs">{t('deepResearchShare.onceNote')}</p>
        </>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        {t('deepResearchShare.expiryLabel')}
        <Select value={share.lifetime} onValueChange={share.setLifetime}>
          <SelectTrigger data-testid="deep-share-lifetime">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DEEP_SHARE_LIFETIME_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {t(option.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      {share.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('deepResearchShare.error')}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={share.isPending || share.status?.available !== true}
          onClick={share.create}
          data-testid="deep-share-create"
        >
          {t(isActive ? 'deepResearchShare.replace' : 'deepResearchShare.create')}
        </Button>
        {share.status?.createdAt ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={share.isPending}
            onClick={share.stop}
            data-testid="deep-share-stop"
          >
            {t('deepResearchShare.stop')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
