import type { HighlightFailureReasonView } from '@claw/shared-types';

import type { TranslateFunction } from '@/types';
import { highlightFailureReasonLine } from '@/utilities/highlight-failure.utility';

/** The plain reasons a job failed, one for each stage, for its owner. Never a provider or a model. */
export function HighlightFailureReasons({
  reasons,
  t,
}: {
  reasons: readonly HighlightFailureReasonView[];
  t: TranslateFunction;
}): React.ReactElement | null {
  if (reasons.length === 0) {
    return null;
  }
  return (
    <div className="mt-2">
      <p className="font-semibold">{t('highlights.job.failureReasonsTitle')}</p>
      <ul className="list-disc ps-5">
        {reasons.map((reason) => (
          <li key={[reason.stage, reason.code].join(':')}>
            {highlightFailureReasonLine(reason, t)}
          </li>
        ))}
      </ul>
    </div>
  );
}
