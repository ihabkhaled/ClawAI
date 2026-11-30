import { Input } from '@/components/ui/input';
import type { HighlightApprovalFieldProps } from '@/types/highlight-component.types';
import { formatMicroUsd } from '@/utilities/credit.utility';

/** The maximum the user approves: work pauses before it would cost more. */
export function HighlightApprovalField({
  estimate,
  start,
  t,
  locale,
}: HighlightApprovalFieldProps): React.ReactElement {
  const isInvalid = start.approvedMaxMicroUsd === null;
  return (
    <div className="space-y-1">
      <label htmlFor="highlight-approved" className="text-sm font-medium">
        {t('highlights.estimate.approveLabel')}
      </label>
      <Input
        id="highlight-approved"
        name="highlight-approved"
        inputMode="decimal"
        dir="ltr"
        value={start.approvedText}
        error={isInvalid}
        aria-describedby="highlight-approved-hint"
        onChange={(event) => start.setApprovedText(event.target.value)}
      />
      <p
        id="highlight-approved-hint"
        className={isInvalid ? 'text-destructive text-xs' : 'text-muted-foreground text-xs'}
      >
        {t(isInvalid ? 'highlights.estimate.approveInvalid' : 'highlights.estimate.approveHint', {
          low: formatMicroUsd(estimate.highMicroUsd, locale),
          max: formatMicroUsd(estimate.maxApprovedMaxMicroUsd, locale),
        })}
      </p>
    </div>
  );
}
