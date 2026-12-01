import type { NormalizedModel } from '../types/connectors.types';

/**
 * The vision column one sync writes on a row it already has. Empty when the provider said nothing
 * about images this time, so a failed lookup never turns a seeing model blind.
 */
export function syncVisionUpdate(model: NormalizedModel): { supportsVision?: boolean } {
  return model.capabilities.visionUnreported === true
    ? {}
    : { supportsVision: model.capabilities.supportsVision };
}
