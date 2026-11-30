import { AdminHighlightPolicyProblem } from '@/components/admin/highlights/admin-highlight-policy-problem';
import { Input } from '@/components/ui/input';
import type { AdminHighlightPolicyRowsProps } from '@/types/highlight-admin.types';

/** A grid of numeric policy fields. Money is typed in dollars and stored as micro-USD. */
export function AdminHighlightPolicyRows({
  rows,
  onChange,
  t,
}: AdminHighlightPolicyRowsProps): React.ReactElement {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) => (
        <div key={row.path} className="space-y-1">
          <label htmlFor={`policy-${row.path}`} className="text-sm font-medium">
            {t(row.labelKey)}
          </label>
          <Input
            id={`policy-${row.path}`}
            name={`policy-${row.path}`}
            inputMode="decimal"
            dir="ltr"
            value={row.value}
            error={row.isInvalid || row.problem !== null}
            aria-describedby={row.problem === null ? undefined : `policy-${row.path}-problem`}
            placeholder={row.isOptional ? t('highlights.admin.blankNoLimit') : row.placeholder}
            onChange={(event) => onChange(row.path, event.target.value)}
          />
          {row.problem === null ? null : (
            <AdminHighlightPolicyProblem
              id={`policy-${row.path}-problem`}
              problem={row.problem}
              t={t}
            />
          )}
        </div>
      ))}
    </div>
  );
}
