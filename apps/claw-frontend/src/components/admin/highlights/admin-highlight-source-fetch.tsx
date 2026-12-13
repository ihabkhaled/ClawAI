import { AdminHighlightSourceFetchTest } from '@/components/admin/highlights/admin-highlight-source-fetch-test';
import { AdminHighlightSourceFetchToken } from '@/components/admin/highlights/admin-highlight-source-fetch-token';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  HIGHLIGHT_SOURCE_FETCH_NUMBER_FIELDS,
  HIGHLIGHT_SOURCE_FETCH_QUALITIES,
} from '@/constants/highlight-source-fetch.constants';
import type { AdminHighlightSourceFetchProps } from '@/types/highlight-source-fetch.types';

/**
 * The paid service used when YouTube refuses our server (ADR-302): the switch, the write-only API
 * token, the source quality, the three limits, a "Test" button and today's paid calls.
 */
export function AdminHighlightSourceFetch({
  sourceFetch,
  t,
}: AdminHighlightSourceFetchProps): React.ReactElement {
  const { view, form } = sourceFetch;
  return (
    <section
      id="source-fetch-setup"
      aria-labelledby="admin-highlight-source-fetch"
      className="flex flex-col gap-3"
      data-testid="admin-source-fetch"
    >
      <h2 id="admin-highlight-source-fetch" className="text-base font-semibold">
        {t('highlights.admin.sourceFetchTitle')}
      </h2>
      <p className="text-muted-foreground max-w-xl text-sm">
        {t('highlights.admin.sourceFetchIntro')}
      </p>
      {sourceFetch.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.admin.loading')}</p>
      ) : null}
      {sourceFetch.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {t('highlights.admin.error')}
        </p>
      ) : null}
      {sourceFetch.isLocked ? (
        <p role="alert" className="text-warning text-sm" data-testid="admin-source-fetch-locked">
          {t('highlights.admin.sourceFetchEncryptionMissing')}
        </p>
      ) : null}
      {view === null ? null : (
        <form
          className="flex max-w-xl flex-col gap-3"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            sourceFetch.save();
          }}
        >
          <label className="touch:min-h-11 flex items-center gap-2 text-sm">
            <Switch
              checked={form.enabled}
              disabled={sourceFetch.isLocked}
              onCheckedChange={sourceFetch.setEnabled}
            />
            {t('highlights.admin.sourceFetchEnabled')}
          </label>
          <AdminHighlightSourceFetchToken sourceFetch={sourceFetch} t={t} />
          <div className="space-y-1">
            <label htmlFor="source-fetch-quality" className="text-sm font-medium">
              {t('highlights.admin.sourceFetchQuality')}
            </label>
            <Select
              value={String(form.quality)}
              disabled={sourceFetch.isLocked}
              onValueChange={(value) => {
                const quality = HIGHLIGHT_SOURCE_FETCH_QUALITIES.find(
                  (option) => String(option) === value,
                );
                if (quality !== undefined) {
                  sourceFetch.setQuality(quality);
                }
              }}
            >
              <SelectTrigger
                id="source-fetch-quality"
                dir="ltr"
                className="w-32"
                aria-describedby="source-fetch-quality-help"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HIGHLIGHT_SOURCE_FETCH_QUALITIES.map((quality) => (
                  <SelectItem key={quality} value={String(quality)}>
                    {`${quality}p`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p id="source-fetch-quality-help" className="text-muted-foreground text-xs">
              {t('highlights.admin.sourceFetchQualityHelp')}
            </p>
            <p className="text-muted-foreground text-xs" data-testid="admin-source-fetch-cap">
              {view.maxSourceHeight === null
                ? t('highlights.admin.sourceFetchQualityCapAny')
                : t('highlights.admin.sourceFetchQualityCap', { height: view.maxSourceHeight })}
              {sourceFetch.qualityInForce === form.quality
                ? null
                : ` ${t('highlights.admin.sourceFetchQualityCapped', { quality: sourceFetch.qualityInForce })}`}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {HIGHLIGHT_SOURCE_FETCH_NUMBER_FIELDS.map((field) => {
              const problem = sourceFetch.problems[field.key];
              return (
                <div key={field.key} className="space-y-1">
                  <label htmlFor={`source-fetch-${field.key}`} className="text-sm font-medium">
                    {t(field.labelKey)}
                  </label>
                  <Input
                    id={`source-fetch-${field.key}`}
                    name={`source-fetch-${field.key}`}
                    inputMode="numeric"
                    dir="ltr"
                    value={form[field.key]}
                    disabled={sourceFetch.isLocked}
                    error={problem !== null}
                    aria-describedby={
                      problem === null ? undefined : `source-fetch-${field.key}-problem`
                    }
                    onChange={(event) => sourceFetch.setNumber(field.key, event.target.value)}
                  />
                  {problem === null ? null : (
                    <p
                      id={`source-fetch-${field.key}-problem`}
                      className="text-destructive text-xs"
                    >
                      {t(problem.messageKey, problem.params)}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-sm" data-testid="admin-source-fetch-calls-today">
            {t('highlights.admin.sourceFetchCallsToday', { count: view.callsToday })}
          </p>
          <AdminHighlightSourceFetchTest sourceFetch={sourceFetch} t={t} />
          <Button
            type="submit"
            className="touch:min-h-11 self-start"
            disabled={!sourceFetch.canSave}
            isLoading={sourceFetch.isSaving}
          >
            {t('highlights.admin.save')}
          </Button>
        </form>
      )}
    </section>
  );
}
