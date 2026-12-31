import { DOCUMENTED_EFFORT_VALUES } from '../constants/model-effort.constants';
import type { NormalizedModel } from '../types/connectors.types';

/**
 * The effort column one sync writes: what the provider's listing said, else the documented table. Empty object when
 * neither knows, so a listing that stays silent never wipes a stored value.
 */
export function syncEffortFields(
  model: NormalizedModel,
  provider: string,
): { effortValues?: string[] } {
  // Gemini lists its models as `models/<id>`; the documented table holds the plain id.
  const documentedId = model.modelKey.replace(/^models\//u, '');
  const values =
    model.capabilities.effortValues ??
    new Map(Object.entries(DOCUMENTED_EFFORT_VALUES))
      .get(provider)
      ?.find((group) => group.models.includes(documentedId))?.values;
  return values === undefined ? {} : { effortValues: [...values] };
}
