import type { HighlightAdminJobView } from '@claw/shared-types';

import { Badge } from '@/components/ui/badge';
import type { TranslateFunction } from '@/types';
import { highlightAdminSideKey } from '@/utilities/highlight-failure.utility';

/** A failed job's headline code and every reason with stage, code, side, provider, model and count (admin only, ADR-305). */
export function AdminHighlightFailureCell({
  job,
  t,
}: {
  job: {
    failureCode: HighlightAdminJobView['failureCode'];
    failureReasons: HighlightAdminJobView['failureReasons'];
  };
  t: TranslateFunction;
}): React.ReactElement | null {
  if (job.failureCode === null && job.failureReasons.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1 text-xs">
      {job.failureCode === null ? null : (
        <bdi dir="ltr" className="font-mono break-all">
          {job.failureCode}
        </bdi>
      )}
      <ul className="flex flex-col gap-1">
        {job.failureReasons.map((reason) => (
          <li
            key={[reason.stage, reason.code, reason.provider, reason.model].join(':')}
            className="flex flex-wrap items-center gap-1"
          >
            <bdi dir="ltr" className="font-mono">
              {[reason.stage, reason.code].join(' · ')}
            </bdi>
            <Badge variant="outline">{t(highlightAdminSideKey(reason.side))}</Badge>
            {reason.provider === null && reason.model === null ? null : (
              <bdi dir="ltr" className="font-mono">
                {[reason.provider, reason.model].filter((part) => part !== null).join(' / ')}
              </bdi>
            )}
            <span>{`×${String(reason.count)}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
