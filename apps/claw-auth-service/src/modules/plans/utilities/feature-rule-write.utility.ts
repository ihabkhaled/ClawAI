import { type PlanFeatureKey } from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
import { type FeatureRuleValues } from '../types/feature-rule-values.types';

/**
 * The one statement that writes a plan feature rule. It takes the client as an
 * argument so a caller already inside a transaction (a plan write that must land
 * together with its rule) and a caller outside one run exactly the same upsert.
 */
export async function upsertFeatureRuleOn(
  client: Pick<PrismaSession, 'orm'>,
  planId: string,
  feature: PlanFeatureKey,
  rule: FeatureRuleValues,
): Promise<void> {
  await client.orm.public.PlanFeatureRule.upsert({
    create: { planId, feature, ...rule },
    update: rule,
    conflictOn: ['planId', 'feature'],
  });
}
