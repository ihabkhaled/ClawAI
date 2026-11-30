import { Search } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AdminUsageLookupViewProps } from '@/types/admin-usage-lookup.types';

/** One user's use of a feature, looked up by user id (shown on the users page). */
export function AdminUsageLookupView({
  idPrefix,
  lookup,
}: AdminUsageLookupViewProps): ReactElement {
  const { t, result } = lookup;
  return (
    <section
      aria-labelledby={`${idPrefix}-title`}
      className="flex flex-col gap-3"
      data-testid="admin-usage-lookup"
    >
      <div className="flex flex-col gap-1">
        <h2 id={`${idPrefix}-title`} className="text-base font-semibold">
          {t('featureAccess.lookup.title')}
        </h2>
        <p className="text-muted-foreground text-sm">{t('featureAccess.lookup.help')}</p>
      </div>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          lookup.search();
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-sm">
          <label htmlFor={`${idPrefix}-user`} className="text-sm font-medium">
            {t('featureAccess.lookup.userId')}
          </label>
          <Input
            id={`${idPrefix}-user`}
            dir="ltr"
            autoComplete="off"
            value={lookup.userIdText}
            aria-invalid={lookup.isInvalid}
            onChange={(event) => lookup.setUserIdText(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          className="touch:min-h-11 self-start sm:self-auto"
          disabled={!lookup.canSearch}
          isLoading={lookup.isLoading}
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          {t('featureAccess.lookup.search')}
        </Button>
      </form>
      {lookup.isInvalid ? (
        <p className="text-destructive text-xs" role="alert">
          {t('featureAccess.lookup.invalidId')}
        </p>
      ) : null}
      {lookup.isError ? (
        <p className="text-destructive text-sm" role="alert">
          {t('featureAccess.lookup.error')}
        </p>
      ) : null}
      {result === null ? null : (
        <div className="border-border flex flex-col gap-3 rounded-lg border p-3">
          {result.isPlanUnknown ? (
            <p className="text-warning text-sm" role="status">
              {t('featureAccess.lookup.planUnknown')}
            </p>
          ) : null}
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {result.lines.map((line) => (
              <div key={line.id} className="min-w-0">
                <dt className="text-muted-foreground text-xs">{line.label}</dt>
                <dd className="text-sm font-medium break-words">
                  <bdi>{line.value}</bdi>
                </dd>
              </div>
            ))}
          </dl>
          {result.sections.map((section) =>
            section.rows.length === 0 ? null : (
              <div key={section.id} className="flex min-w-0 flex-col gap-1">
                <h3 className="text-sm font-semibold">{section.title}</h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {section.rows.map((row) => (
                    <li key={row} className="break-words">
                      <bdi>{row}</bdi>
                    </li>
                  ))}
                </ul>
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}
