import { HighlightSourceFetchTestStatus } from '@claw/shared-types';

import { Button } from '@/components/ui/button';
import { HIGHLIGHT_SOURCE_FETCH_TEST_KEYS } from '@/constants/highlight-source-fetch.constants';
import type { AdminHighlightSourceFetchProps } from '@/types/highlight-source-fetch.types';

/** The "Test" button: asks the service about the saved token and shows a fixed set of answers. */
export function AdminHighlightSourceFetchTest({
  sourceFetch,
  t,
}: AdminHighlightSourceFetchProps): React.ReactElement {
  const result = sourceFetch.testResult;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          className="touch:min-h-11"
          disabled={!sourceFetch.canTest}
          isLoading={sourceFetch.isTesting}
          data-testid="admin-source-fetch-test"
          onClick={sourceFetch.test}
        >
          {t('highlights.admin.sourceFetchTest')}
        </Button>
        <span className="text-muted-foreground text-xs">
          {t('highlights.admin.sourceFetchTestHint')}
        </span>
      </div>
      <div
        role="status"
        aria-live="polite"
        className="text-sm"
        data-testid="admin-source-fetch-result"
      >
        {sourceFetch.testFailed ? (
          <p className="text-destructive">{t('highlights.admin.sourceFetchTestError')}</p>
        ) : null}
        {result === null ? null : (
          <>
            <p
              className={
                result.status === HighlightSourceFetchTestStatus.OK ? undefined : 'text-destructive'
              }
            >
              {t(HIGHLIGHT_SOURCE_FETCH_TEST_KEYS[result.status])}
            </p>
            {result.status === HighlightSourceFetchTestStatus.OK && result.plan !== null ? (
              <p className="text-muted-foreground">
                {t('highlights.admin.sourceFetchTestPlan', { plan: result.plan })}
              </p>
            ) : null}
            {result.status === HighlightSourceFetchTestStatus.OK &&
            result.creditLeftUsd !== null ? (
              <p className="text-muted-foreground">
                {t('highlights.admin.sourceFetchTestCredit', {
                  amount: result.creditLeftUsd.toFixed(2),
                })}
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
