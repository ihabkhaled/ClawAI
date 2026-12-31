import type { Prisma } from '../../../generated/prisma';
import { moneyStateOf } from './deep-job-removal.utility';

/**
 * Takes the words out of the plan state of the jobs `where` matches and keeps the counts. Call it in the transaction
 * that removed their texts, AFTER that write: the rows are locked by then, so no checkpoint slips in between.
 */
export async function stripPlanStates(
  tx: Prisma.TransactionClient,
  where: Prisma.ResearchJobWhereInput,
): Promise<void> {
  const rows = await tx.researchJob.findMany({ where, select: { id: true, planState: true } });
  for (const row of rows) {
    await tx.researchJob.updateMany({
      where: { id: row.id },
      data: { planState: moneyStateOf(row.planState) as unknown as Prisma.InputJsonObject },
    });
  }
}
