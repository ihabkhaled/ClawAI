import { BadgeVariant, ModelLifecycle } from '@/enums';
import { ConnectorModelLifecycle } from '@/enums/connector-model-lifecycle.enum';

/**
 * Get the appropriate badge variant for a model lifecycle status.
 */
export function getLifecycleBadgeVariant(lifecycle: string): BadgeVariant {
  switch (lifecycle) {
    case ModelLifecycle.GA:
    case ConnectorModelLifecycle.ACTIVE:
      return BadgeVariant.DEFAULT;
    case ModelLifecycle.PREVIEW:
    case ModelLifecycle.BETA:
      return BadgeVariant.SECONDARY;
    case ModelLifecycle.DEPRECATED:
    case ConnectorModelLifecycle.DEPRECATED:
    case ConnectorModelLifecycle.SUNSET:
    case ConnectorModelLifecycle.REMOVED:
      return BadgeVariant.DESTRUCTIVE;
    default:
      return BadgeVariant.OUTLINE;
  }
}
