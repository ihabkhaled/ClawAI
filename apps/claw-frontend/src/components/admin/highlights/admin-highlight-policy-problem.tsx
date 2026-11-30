import type { AdminHighlightPolicyProblemProps } from '@/types/highlight-admin.types';

/** Why the server would refuse this value. */
export function AdminHighlightPolicyProblem({
  id,
  problem,
  t,
}: AdminHighlightPolicyProblemProps): React.ReactElement {
  return (
    <p id={id} className="text-destructive text-xs">
      {t(problem.messageKey, {
        ...problem.params,
        field: problem.fieldLabelKey === undefined ? '' : t(problem.fieldLabelKey),
      })}
    </p>
  );
}
