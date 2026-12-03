import { CostConfidence } from '@/enums/router-models.enum';
import type { RouterModel } from '@/types/router-models.types';
import type { RouterModelRowDisplay } from '@/types/use-router-models-page.types';

export function toRouterModelRowDisplay(model: RouterModel): RouterModelRowDisplay {
  return {
    id: model.id,
    provider: model.provider,
    modelKey: model.modelKey,
    displayName: model.displayName,
    isLocal: model.isLocal,
    isRouterOnly: model.isRouterOnly,
    lifecycle: model.lifecycle,
    qualityTier: model.qualityTier,
    costClass: model.costClass,
    costConfidenceKey: costConfidenceKey(model.costConfidence),
    privacy: model.privacySupport,
    latencyP95Ms: model.latencyP95Ms,
  };
}

/** The translation key of how sure a price is; `null` when it is not known. */
function costConfidenceKey(confidence: CostConfidence): string | null {
  switch (confidence) {
    case CostConfidence.EXACT:
      return 'routing.models.confidenceExact';
    case CostConfidence.ESTIMATED:
      return 'routing.models.confidenceEstimated';
    case CostConfidence.UNKNOWN:
      return null;
  }
}
