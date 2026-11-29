import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpStatus } from '@nestjs/common';

import { LOCAL_ONLY_ROUTING_MODES } from '../../../common/constants/execution.constants';
import { BusinessException } from '../../../common/errors';
import {
  CLOUD_FORWARDED_MODEL_TAG,
  LOCAL_ONLY_BLOCKED_CODE,
  LOCAL_ONLY_BLOCKED_MESSAGE,
} from '../constants/local-only.constants';
import { VISION_HELPER_LOCAL_PROVIDERS } from '../constants/vision-helper.constants';
import type { LocalOnlyTarget, LocalOnlyTurn } from '../types/local-only.types';
import { isGenerationProvider } from './generation-provider.utility';

const localOnlyStorage = new AsyncLocalStorage<LocalOnlyTurn>();

export function isLocalOnlyMode(mode: string | null | undefined): boolean {
  return mode !== null && mode !== undefined && LOCAL_ONLY_ROUTING_MODES.has(mode);
}

/** True only for a model the operator's own runtime runs. The `OLLAMA` connector is Ollama Cloud. */
export function isOnPremiseModel(provider: string, model: string): boolean {
  return VISION_HELPER_LOCAL_PROVIDERS.has(provider) && !CLOUD_FORWARDED_MODEL_TAG.test(model);
}

/** The chokepoint may rewrite `x:cloud` to `x` for the Ollama connector, so both read as one. */
function localOnlyTargetKey(provider: string, model: string): string {
  return JSON.stringify([provider, model.replace(/:cloud$/iu, '')]);
}

/**
 * The local-only state of a turn, or undefined when neither the message nor its thread is
 * local-only. A LOCAL_ONLY message allows no cloud model at all. Otherwise (PRIVACY_FIRST, or a
 * local-only thread with another message mode) the models chosen to ANSWER may still run:
 * routing sends PRIVACY_FIRST to a cloud model when no local runtime is up, and a manual pick is
 * the user's own choice for that message.
 */
export function localOnlyTurnOf(
  messageMode: string | null | undefined,
  threadMode: string | null | undefined,
  answerTargets: ReadonlyArray<LocalOnlyTarget>,
): LocalOnlyTurn | undefined {
  if (!isLocalOnlyMode(messageMode) && !isLocalOnlyMode(threadMode)) {
    return undefined;
  }
  const allowed = messageMode === 'LOCAL_ONLY' ? [] : answerTargets;
  return {
    allowedAnswerTargets: new Set(
      allowed.map((target) => localOnlyTargetKey(target.provider, target.model)),
    ),
  };
}

/** Runs `work`, and everything it starts, as part of the turn; without a turn it just runs. */
export function runInLocalOnlyScope<T>(turn: LocalOnlyTurn | undefined, work: () => T): T {
  return turn === undefined ? work() : localOnlyStorage.run(turn, work);
}

export function currentLocalOnlyTurn(): LocalOnlyTurn | undefined {
  return localOnlyStorage.getStore();
}

/**
 * The chokepoint's rule. Throws for a cloud model inside a local-only turn unless it is one the
 * turn answers with. Generation providers are routed (to the local runtime) before this point.
 */
export function assertLocalOnlyAllows(provider: string, model: string): void {
  const turn = currentLocalOnlyTurn();
  if (
    turn === undefined ||
    isGenerationProvider(provider) ||
    isOnPremiseModel(provider, model) ||
    turn.allowedAnswerTargets.has(localOnlyTargetKey(provider, model))
  ) {
    return;
  }
  throw new BusinessException(
    LOCAL_ONLY_BLOCKED_MESSAGE,
    LOCAL_ONLY_BLOCKED_CODE,
    HttpStatus.CONFLICT,
  );
}

export function isLocalOnlyRefusal(error: unknown): boolean {
  return error instanceof BusinessException && error.code === LOCAL_ONLY_BLOCKED_CODE;
}
