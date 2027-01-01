import type { ModelAccessor } from '@prisma/orm-postgres/orm-client';

import type { Contract } from '../../../../generated/prisma';

/** What says whether a job's results may still be read. */
export type HighlightResultsDeadline = {
  /** Set when the job finishes; null until then. */
  clipsExpireAt: Date | null;
  /** Set once the results are gone for good. */
  resultsWipedAt: Date | null;
};

/** A condition on a job row, for `where` on the job or a relation filter on it. */
/** The expression half of a filter: enough for `where()`, whichever operators built it. */
type HighlightNullCheck = ReturnType<
  ModelAccessor<Contract, 'HighlightJob'>['resultsWipedAt']['isNull']
>;
type HighlightBooleanExpression = Pick<HighlightNullCheck, 'buildAst'> & {
  returnType: { codecId: HighlightNullCheck['returnType']['codecId']; nullable: boolean };
};

export type HighlightJobCondition = (
  job: ModelAccessor<Contract, 'HighlightJob'>,
) => HighlightBooleanExpression;
