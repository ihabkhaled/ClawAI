import { isPricedMediaModel } from '@claw/shared-utilities';
import type { ModelKind } from '../../../generated/prisma';
import { MEDIA_MODEL_KINDS } from '../constants/model-kind.constants';
import type { NormalizedModel } from '../types/connectors.types';
import { mediaOutputKind } from './model-kind.utility';

/**
 * A kind the adapter read from the provider itself (Gemini's method list)
 * wins over the id guess. Only a non-chat verdict is written, and on an update
 * an EMBEDDING, RERANKER or TOOL verdict also pulls the row out of the catalog,
 * so an EXPOSED row cannot keep serving chat. A media or decision verdict
 * (AUDIO, IMAGE, VIDEO, TRANSCRIPTION, DECISION) is written without touching
 * exposure: an admin who exposed such a model keeps it exposed, and the kind
 * alone keeps it out of the chat catalog.
 *
 * Exception: a media-generation model routing prices (image, video, speech, music) is
 * offered by policy. Google's method list calls Veo and Imagen "predict" models (TOOL), which
 * would unexpose them on every sync, so for those the adapter verdict is ignored; the id
 * rules in `nonChatKind` still mark them. The same holds for any model the shared media
 * tables know as image or video output: a TOOL verdict never beats IMAGE or VIDEO.
 */
export function adapterKindFields(
  model: NormalizedModel,
  isUpdate: boolean,
  provider?: string,
): { kind?: ModelKind; exposure?: 'UNEXPOSED' } {
  if (provider !== undefined && isPricedMediaModel(provider, model.modelKey)) return {};
  if (model.kind === undefined || model.kind === 'CHAT') return {};
  if (model.kind === 'TOOL' && mediaOutputKind(model.modelKey, provider) !== null) return {};
  if (MEDIA_MODEL_KINDS.has(model.kind)) return { kind: model.kind };
  return isUpdate ? { kind: model.kind, exposure: 'UNEXPOSED' } : { kind: model.kind };
}

/**
 * Exposure policy for a newly discovered model: a priced media model starts EXPOSED (it has a
 * cost class, so plan limits apply); everything else starts UNEXPOSED until an admin decides.
 * Never applied on update, so an admin who hides one keeps it hidden.
 */
export function newMediaModelExposure(
  provider: string,
  modelKey: string,
): { exposure?: 'EXPOSED' } {
  return isPricedMediaModel(provider, modelKey) ? { exposure: 'EXPOSED' } : {};
}
