import type { DeepResearchPlanFacts } from '@/types/deep-research-marketing.types';
import type { PublicPlan } from '@/types/public-pricing.types';

/**
 * What the live plan catalogue says about Deep research, or null when it says nothing.
 *
 * The auth service drops the Deep research fields from the catalogue until the feature has
 * launched publicly, so "no plan carries the field" IS the not-launched state. A null catalogue
 * (unreachable, 503) reads the same way: a page that cannot prove the launch stays hidden and
 * writes no number of its own.
 */
export function buildDeepResearchPlanFacts(
  catalog: readonly PublicPlan[] | null,
): DeepResearchPlanFacts | null {
  if (catalog === null) {
    return null;
  }
  const carrying = catalog.filter((plan) => plan.deepResearchJobsPerMonth !== undefined);
  if (carrying.length === 0) {
    return null;
  }
  const price = carrying
    .map((plan) => plan.deepResearchOveragePriceMicroUsd)
    .find((value): value is number => typeof value === 'number' && value > 0);
  return {
    plans: [...carrying]
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .map((plan) => ({
        slug: plan.slug,
        name: plan.name,
        jobsPerMonth: plan.deepResearchJobsPerMonth ?? null,
        maxCostMicroUsdPerJob: plan.deepResearchMaxCostMicroUsdPerJob ?? null,
      })),
    overagePriceMicroUsd: price ?? null,
  };
}

/** Fills `{count}` / `{price}` in a translated template. */
export function fillTemplate(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.split(`{${key}}`).join(value),
    template,
  );
}
