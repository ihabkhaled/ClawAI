import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import type { PrismaSession } from '../../../generated/prisma/client';
import type { ResearchJobCondition } from '../types/deep-job-condition.types';
import { moneyStateOf } from './deep-job-removal.utility';

/**
 * Takes the words out of the plan state of the jobs `where` matches and keeps the counts. Call it in the transaction
 * that removed their texts, AFTER that write: the rows are locked by then, so no checkpoint slips in between.
 */
export async function stripPlanStates(
  tx: PrismaSession,
  where: ResearchJobCondition,
): Promise<void> {
  const rows = await tx.orm.public.ResearchJob.where(where).select('id', 'planState').all();
  for (const row of rows) {
    await tx.orm.public.ResearchJob.where({ id: row.id }).updateAndCount({
      planState: toInputJson(moneyStateOf(row.planState)),
    });
  }
}
