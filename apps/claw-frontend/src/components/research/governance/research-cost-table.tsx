import {
  RESEARCH_GOVERNANCE_CELL_CLASS,
  RESEARCH_GOVERNANCE_ROW_CLASS,
} from '@/constants/research-governance.constants';
import { ResearchCostGroupBy } from '@/enums/research-governance.enum';
import type { ResearchCostTableProps } from '@/types/research-governance.types';
import { costTableRows, formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** The dearest users or Threads of the window: exact call counts and the estimated cost. */
export function ResearchCostTable({
  t,
  locale,
  report,
  groupBy,
}: ResearchCostTableProps): React.ReactElement {
  const subject =
    groupBy === ResearchCostGroupBy.USER
      ? t('researchGovernance.costs.col.user')
      : t('researchGovernance.costs.col.thread');
  const rows = costTableRows(report, groupBy, t);
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-sm" data-testid="research-cost-empty">
        {t('researchGovernance.costs.empty')}
      </p>
    );
  }
  return (
    <div className="touch:border-0 max-w-full overflow-x-auto rounded border">
      <table className="touch:block w-full text-sm" data-testid="research-cost-table">
        <thead className="touch:hidden">
          <tr className="bg-muted/50 text-muted-foreground text-xs uppercase">
            <th className="px-3 py-2 text-start">{subject}</th>
            <th className="px-3 py-2 text-start">{t('researchGovernance.costs.col.runs')}</th>
            <th className="px-3 py-2 text-start">{t('researchGovernance.costs.col.deepRuns')}</th>
            <th className="px-3 py-2 text-start">{t('researchGovernance.costs.col.searches')}</th>
            <th className="px-3 py-2 text-start">{t('researchGovernance.costs.col.pages')}</th>
            <th className="px-3 py-2 text-start">{t('researchGovernance.costs.col.estimate')}</th>
          </tr>
        </thead>
        <tbody className="touch:block touch:space-y-3">
          {rows.map((row) => (
            <tr key={row.key} className={RESEARCH_GOVERNANCE_ROW_CLASS}>
              <td data-label={subject} className={RESEARCH_GOVERNANCE_CELL_CLASS}>
                <span className="min-w-0 font-mono text-xs break-all" dir="ltr">
                  {row.label}
                </span>
                {row.owner === null ? null : (
                  <span className="text-muted-foreground block font-mono text-xs break-all">
                    {t('researchGovernance.costs.owner', { user: row.owner })}
                  </span>
                )}
              </td>
              <td
                data-label={t('researchGovernance.costs.col.runs')}
                className={RESEARCH_GOVERNANCE_CELL_CLASS}
              >
                {row.runs}
              </td>
              <td
                data-label={t('researchGovernance.costs.col.deepRuns')}
                className={RESEARCH_GOVERNANCE_CELL_CLASS}
              >
                {row.deepRuns}
              </td>
              <td
                data-label={t('researchGovernance.costs.col.searches')}
                className={RESEARCH_GOVERNANCE_CELL_CLASS}
              >
                {row.searchCalls + row.platformCalls}
              </td>
              <td
                data-label={t('researchGovernance.costs.col.pages')}
                className={RESEARCH_GOVERNANCE_CELL_CLASS}
              >
                {row.pageFetches}
              </td>
              <td
                data-label={t('researchGovernance.costs.col.estimate')}
                className={RESEARCH_GOVERNANCE_CELL_CLASS}
              >
                {formatEstimatedUsd(row.costMicroUsd, locale)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
