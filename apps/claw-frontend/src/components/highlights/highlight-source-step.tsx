import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HIGHLIGHT_URL_LIMIT_CHARS } from '@/constants/highlight.constants';
import type { HighlightWizardStepProps } from '@/types/highlight-component.types';
import { formatHighlightTime } from '@/utilities/highlight-format.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** Step 1: paste a link and check it. The preview holds only for the checked address. */
export function HighlightSourceStep({ wizard }: HighlightWizardStepProps): React.ReactElement {
  const { t, source, form } = wizard;
  const { probe } = source;
  const limits = wizard.config.config?.limits;
  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          source.check();
        }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="highlight-url" className="text-sm font-medium">
            {t('highlights.wizard.urlLabel')}
          </label>
          <Input
            id="highlight-url"
            name="highlight-url"
            type="url"
            inputMode="url"
            dir="ltr"
            maxLength={HIGHLIGHT_URL_LIMIT_CHARS}
            value={form.url}
            placeholder={t('highlights.wizard.urlPlaceholder')}
            aria-describedby={source.error === null ? undefined : 'highlight-url-error'}
            error={source.error !== null}
            onChange={(event) => source.setUrl(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          disabled={!source.canCheck || source.isChecking}
          isLoading={source.isChecking}
        >
          {t('highlights.wizard.check')}
        </Button>
      </form>
      {source.error === null ? null : (
        <p id="highlight-url-error" role="alert" className="text-destructive text-sm">
          {source.error}
        </p>
      )}
      {limits === undefined ? null : (
        <ul className="text-muted-foreground list-none space-y-1 text-xs">
          <li>
            {t('highlights.wizard.limitSource', {
              minutes: Math.floor(limits.maxSourceSeconds / 60),
            })}
          </li>
          {limits.jobsPerMonth === null ? null : (
            <li>
              {t('highlights.wizard.limitMonthly', {
                used: limits.jobsUsedThisMonth,
                limit: limits.jobsPerMonth,
              })}
            </li>
          )}
        </ul>
      )}
      {probe === null ? null : (
        <div
          className="border-border bg-card space-y-2 rounded-lg border p-4"
          data-testid="highlight-source-preview"
        >
          <p role="status" className="text-success text-sm font-medium">
            {t('highlights.wizard.sourceReady')}
          </p>
          {probe.title === null ? null : (
            <p
              dir={resolveTextDirection(probe.title)}
              className="text-start text-sm font-semibold break-words"
            >
              {probe.title}
            </p>
          )}
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground text-xs">
                {t('highlights.wizard.sourcePlatform')}
              </dt>
              <dd>
                <bdi>{probe.platform}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">
                {t('highlights.wizard.sourceDuration')}
              </dt>
              <dd dir="ltr" className="text-start">
                {formatHighlightTime(probe.durationMs)}
              </dd>
            </div>
            {probe.width === null || probe.height === null ? null : (
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t('highlights.wizard.sourceQuality')}
                </dt>
                <dd dir="ltr" className="text-start">
                  {`${String(probe.width)}×${String(probe.height)}`}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
