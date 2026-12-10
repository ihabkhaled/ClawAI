import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  WATCHDOG_REASON_MAX_LENGTH,
  WATCHDOG_SUPPRESSION_FIELD_MAX_LENGTH,
  WATCHDOG_SUPPRESSION_MAX_DAYS,
} from '@/constants/watchdog-triage.constants';
import type { WatchdogSuppressionFormProps } from '@/types/watchdog-triage.types';

export function WatchdogSuppressionForm({
  form,
  disabled,
  t,
}: WatchdogSuppressionFormProps): ReactElement {
  return (
    <form
      className="border-border bg-card grid grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-2"
      aria-label={t('adminWatchdog.triage.suppressions.createTitle')}
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <h3 className="text-sm font-semibold sm:col-span-2">
        {t('adminWatchdog.triage.suppressions.createTitle')}
      </h3>
      <label className="flex min-w-0 flex-col gap-1 text-sm">
        {t('adminWatchdog.triage.suppressions.kind')}
        <Input
          dir="ltr"
          required
          value={form.draft.kind}
          maxLength={WATCHDOG_SUPPRESSION_FIELD_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => form.setField('kind', event.target.value)}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm">
        {t('adminWatchdog.triage.suppressions.days')}
        <Input
          type="number"
          required
          min={1}
          max={WATCHDOG_SUPPRESSION_MAX_DAYS}
          value={form.draft.days}
          disabled={disabled}
          onChange={(event) => form.setField('days', event.target.value)}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm">
        {t('adminWatchdog.triage.suppressions.sourceOptional')}
        <Input
          dir="ltr"
          value={form.draft.source}
          maxLength={WATCHDOG_SUPPRESSION_FIELD_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => form.setField('source', event.target.value)}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm">
        {t('adminWatchdog.triage.suppressions.pathPrefixOptional')}
        <Input
          dir="ltr"
          value={form.draft.pathPrefix}
          maxLength={WATCHDOG_SUPPRESSION_FIELD_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => form.setField('pathPrefix', event.target.value)}
        />
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm sm:col-span-2">
        {t('adminWatchdog.triage.suppressions.reason')}
        <Textarea
          dir="auto"
          required
          rows={2}
          value={form.draft.reason}
          maxLength={WATCHDOG_REASON_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => form.setField('reason', event.target.value)}
        />
      </label>
      <Button
        type="submit"
        size="sm"
        className="touch:min-h-11 justify-self-start"
        disabled={disabled || !form.canSubmit}
        isLoading={form.isPending}
      >
        {t('adminWatchdog.triage.suppressions.create')}
      </Button>
    </form>
  );
}
