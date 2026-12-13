import { PasswordInput } from '@/components/common/password-input';
import { Button } from '@/components/ui/button';
import type { AdminHighlightSourceFetchProps } from '@/types/highlight-source-fetch.types';

/** The write-only API token: never prefilled, never shown again after saving; it can be removed. */
export function AdminHighlightSourceFetchToken({
  sourceFetch,
  t,
}: AdminHighlightSourceFetchProps): React.ReactElement {
  const hasToken = sourceFetch.view?.hasToken === true;
  return (
    <div className="space-y-1">
      <label htmlFor="source-fetch-token" className="text-sm font-medium">
        {t('highlights.admin.sourceFetchToken')}
      </label>
      <PasswordInput
        id="source-fetch-token"
        name="source-fetch-token"
        autoComplete="new-password"
        value={sourceFetch.apiToken}
        disabled={sourceFetch.isLocked}
        placeholder={t(
          hasToken
            ? 'highlights.admin.sourceFetchTokenStoredPlaceholder'
            : 'highlights.admin.sourceFetchTokenPlaceholder',
        )}
        aria-describedby="source-fetch-token-hint"
        onChange={(event) => sourceFetch.setApiToken(event.target.value)}
      />
      <p id="source-fetch-token-hint" className="text-muted-foreground text-xs">
        {t(
          sourceFetch.isRemovingToken
            ? 'highlights.admin.sourceFetchTokenRemoving'
            : 'highlights.admin.sourceFetchTokenHint',
        )}
      </p>
      {hasToken ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11"
          disabled={sourceFetch.isLocked}
          onClick={sourceFetch.toggleRemoveToken}
        >
          {t(
            sourceFetch.isRemovingToken
              ? 'highlights.admin.sourceFetchTokenKeep'
              : 'highlights.admin.sourceFetchTokenRemove',
          )}
        </Button>
      ) : null}
    </div>
  );
}
