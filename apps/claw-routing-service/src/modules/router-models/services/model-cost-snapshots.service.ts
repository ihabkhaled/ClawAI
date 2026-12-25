import { Injectable } from '@nestjs/common';

import { ModelCostRepository } from '../repositories/model-cost.repository';
import { type ModelCostSnapshot } from '../types/model-cost.types';
import { preloadedCostReads } from '../utilities/preloaded-cost-repository.utility';
import { ModelCostService } from './model-cost.service';

/** What `ModelCostService.getSnapshot` answers, for many models, same order as asked. */
@Injectable()
export class ModelCostSnapshotsService {
  constructor(private readonly repository: ModelCostRepository) {}

  async getSnapshots(
    models: ReadonlyArray<{ provider: string; model: string }>,
  ): Promise<ModelCostSnapshot[]> {
    // The same lookup rules as one model, over rows read once per provider.
    const lookup = new ModelCostService(preloadedCostReads(this.repository) as ModelCostRepository);
    // A price found under another spelling carries that row's id; answer with the id asked for,
    // which is what the caller files the price under.
    return Promise.all(
      models.map(async ({ provider, model }) => ({
        ...(await lookup.getSnapshot(provider, model)),
        provider,
        model,
      })),
    );
  }
}
