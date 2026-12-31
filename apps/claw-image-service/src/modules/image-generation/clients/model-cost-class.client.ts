import { Injectable, Logger } from '@nestjs/common';
import { type ModelCostClass } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpGet } from '../../../common/utilities';
import { MODEL_COST_PATH, modelCostClassSchema } from '../constants/model-cost-class.constants';

/** The cost class a cost-class plan judges a model by, from the same routing answer chat-service reads. */
@Injectable()
export class ModelCostClassClient {
  private readonly logger = new Logger(ModelCostClassClient.name);

  /** Null when the model has no price or routing cannot answer: no class plan then allows it. */
  async getCostClass(provider: string, model: string): Promise<ModelCostClass | null> {
    try {
      const answer = await httpGet<unknown>(
        `${AppConfig.get().ROUTING_SERVICE_URL}${MODEL_COST_PATH}/${encodeURIComponent(provider)}/${encodeURIComponent(model)}`,
        { headers: { Authorization: buildInterServiceAuthHeader() } },
      );
      const parsed = modelCostClassSchema.safeParse(answer);
      return parsed.success && parsed.data.isPriced ? parsed.data.costClass : null;
    } catch (error: unknown) {
      this.logger.warn(
        `getCostClass: no class for ${provider}/${model} - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return null;
    }
  }
}
