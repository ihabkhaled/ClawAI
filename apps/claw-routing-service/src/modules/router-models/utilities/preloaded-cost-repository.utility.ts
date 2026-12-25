import { type ModelCostVersion } from '../../../generated/prisma';
import { type ModelCostRepository } from '../repositories/model-cost.repository';
import { type PreloadedCostReads } from '../types/preloaded-cost-reads.types';

/**
 * The reads a price lookup makes, with each provider's rows loaded once and kept for one
 * request. An exact row is then found in memory instead of by a query per spelling.
 */
export function preloadedCostReads(repository: ModelCostRepository): PreloadedCostReads {
  const rows = new Map<string, ReturnType<ModelCostRepository['findActiveForProvider']>>();
  const dearest = new Map<
    string,
    ReturnType<ModelCostRepository['findMostExpensiveForProvider']>
  >();
  const byKey = new Map<string, Promise<Map<string, ModelCostVersion>>>();
  const active = (provider: string): ReturnType<ModelCostRepository['findActiveForProvider']> => {
    const known = rows.get(provider) ?? repository.findActiveForProvider(provider);
    rows.set(provider, known);
    return known;
  };
  return {
    findActiveForProvider: active,
    findMostExpensiveForProvider: (provider) => {
      const known = dearest.get(provider) ?? repository.findMostExpensiveForProvider(provider);
      dearest.set(provider, known);
      return known;
    },
    findActive: async (provider, modelKey) => {
      const known =
        byKey.get(provider) ??
        active(provider).then((list) => new Map(list.map((row) => [row.modelKey, row])));
      byKey.set(provider, known);
      return (await known).get(modelKey) ?? null;
    },
  };
}
