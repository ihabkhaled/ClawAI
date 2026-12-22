import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightTiktokSectionProps } from '@/types/highlight-tiktok.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** Which account posts, its nickname as TikTok reports it, and the shape of the video. */
export function HighlightTiktokAccountFields({
  dialog,
}: HighlightTiktokSectionProps): React.ReactElement {
  const { t } = dialog;
  return (
    <div className="flex flex-col gap-3">
      {!dialog.isLoadingAccounts && dialog.accounts.length === 0 ? (
        <p className="text-sm">{t('highlights.tiktok.needsAccount')}</p>
      ) : null}
      {dialog.accounts.length > 1 ? (
        <div className="space-y-1">
          <label htmlFor="highlight-tiktok-account" className="text-sm font-medium">
            {t('highlights.tiktok.accountLabel')}
          </label>
          <Select
            name="highlight-tiktok-account"
            value={dialog.accountId}
            onValueChange={dialog.setAccountId}
          >
            <SelectTrigger id="highlight-tiktok-account">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {dialog.accounts.map((account) => (
                <SelectItem key={account.id} value={account.id}>
                  {account.nickname}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      {dialog.isLoadingAccounts || dialog.isLoadingCreator ? (
        <p role="status" className="text-muted-foreground text-sm">
          {t('highlights.tiktok.creatorLoading')}
        </p>
      ) : null}
      {dialog.creatorError === null ? null : (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{dialog.creatorError}</p>
          <Button variant="outline" size="sm" onClick={dialog.retryCreator}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {dialog.creator === null ? null : (
        <p className="text-sm font-medium">
          <bdi>{t('highlights.tiktok.postingAs', { nickname: dialog.creator.nickname })}</bdi>
        </p>
      )}
      {dialog.aspects.length > 1 ? (
        <div className="space-y-1">
          <label htmlFor="highlight-tiktok-aspect" className="text-sm font-medium">
            {t('highlights.publication.aspectLabel')}
          </label>
          <Select
            name="highlight-tiktok-aspect"
            value={dialog.aspect ?? ''}
            onValueChange={(value) => {
              const next = dialog.aspects.find((aspect) => aspect === value);
              if (next !== undefined) {
                dialog.setAspect(next);
              }
            }}
          >
            <SelectTrigger id="highlight-tiktok-aspect">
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
    </div>
  );
}
