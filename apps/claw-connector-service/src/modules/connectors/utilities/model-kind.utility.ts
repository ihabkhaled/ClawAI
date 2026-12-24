import { classifyMediaOutputModel } from '@claw/shared-utilities';
import { ModelKind } from '../../../generated/prisma';
import { NON_CHAT_KIND_RULES } from '../constants/model-kind.constants';

/**
 * The non-chat kind a model id says it has, or `null` when the id gives no
 * such signal (the stored kind then stands). Only `CHAT` is offered to users
 * and to the router; every other kind is hidden from the picker unless it
 * generates media (see `isPickerKind`).
 */
export function nonChatKindForModelKey(modelKey: string): ModelKind | null {
  const rule = NON_CHAT_KIND_RULES.find(([pattern]) => pattern.test(modelKey));
  return rule === undefined ? null : rule[1];
}

/**
 * IMAGE, VIDEO or AUDIO when the connector's own media-output table (shared with
 * routing and chat-service) says the model generates it, else `null`. Needs the
 * connector because the tables are per provider: `grok-imagine-video` is VIDEO
 * under GROK and means nothing elsewhere.
 */
export function mediaOutputKind(modelKey: string, provider: string | undefined): ModelKind | null {
  if (provider === undefined) return null;
  const media = classifyMediaOutputModel(modelKey, provider);
  if (media === undefined) return null;
  if (media.kind === 'IMAGE') return ModelKind.IMAGE;
  return media.kind === 'VIDEO' ? ModelKind.VIDEO : ModelKind.AUDIO;
}

/** Spreadable `{ kind }` for a Prisma write; empty when the id gives no non-chat signal. */
export function nonChatKind(modelKey: string, provider?: string): { kind?: ModelKind } {
  const kind = nonChatKindForModelKey(modelKey) ?? mediaOutputKind(modelKey, provider);
  return kind === null ? {} : { kind };
}
