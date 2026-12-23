import type { Prisma } from '../../../generated/prisma';
import { PLUGIN_TAINT_METADATA_KEY } from '../constants/plugin-tools.constants';
import {
  DEEP_RESEARCH_MESSAGE_TYPE,
  DEEP_RESEARCH_METADATA_KEY,
} from '../constants/deep-research.constants';
import { DeepResearchMessageState } from '../enums/deep-research-state.enum';
import type { DeepResearchMessageMeta } from '../types/deep-research.types';

/**
 * The assistant metadata of a Deep research message: `type` for the thread kind, the job and its state, and the
 * marker the next turn reads (the report is built from web pages, so what follows it starts tainted).
 */
export function deepResearchMetadata(meta: DeepResearchMessageMeta): Prisma.InputJsonObject {
  return {
    type: DEEP_RESEARCH_MESSAGE_TYPE,
    [PLUGIN_TAINT_METADATA_KEY]: true,
    [DEEP_RESEARCH_METADATA_KEY]: { ...meta } as Prisma.InputJsonObject,
  };
}

/** The job a stored message carries, or null for any other message. */
export function readDeepResearchMeta(metadata: unknown): DeepResearchMessageMeta | null {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    return null;
  }
  const raw: unknown = Reflect.get(metadata, DEEP_RESEARCH_METADATA_KEY);
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const jobId: unknown = Reflect.get(raw, 'jobId');
  const state: unknown = Reflect.get(raw, 'state');
  return typeof jobId !== 'string' || typeof state !== 'string'
    ? null
    : (raw as DeepResearchMessageMeta);
}

/** True for the placeholder or report message of a job, which can be neither regenerated nor edited. */
export function isDeepResearchMessage(metadata: unknown): boolean {
  return readDeepResearchMeta(metadata) !== null;
}

/** True for the user turn that started a job (its stored research mode). */
export function isDeepResearchTurn(metadata: unknown): boolean {
  return (
    typeof metadata === 'object' &&
    metadata !== null &&
    !Array.isArray(metadata) &&
    Reflect.get(metadata, 'researchMode') === 'DEEP_RESEARCH'
  );
}

export function isFinalState(state: DeepResearchMessageState): boolean {
  return (
    state === DeepResearchMessageState.WRITTEN ||
    state === DeepResearchMessageState.PARTIAL ||
    state === DeepResearchMessageState.FAILED
  );
}
