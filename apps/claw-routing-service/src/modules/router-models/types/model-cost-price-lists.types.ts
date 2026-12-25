import { type ModelCostVersion } from '../../../generated/prisma';

/** Price lists already read during one lookup, by provider. */
export type ProviderPriceLists = {
  dearest?: Map<string, Promise<ModelCostVersion | null>>;
  active?: Map<string, Promise<ModelCostVersion[]>>;
};
