import {
  DEEP_RESEARCH_SURFACE_METADATA_KEY,
  DEEP_RESEARCH_SURFACE_PLAN_KEY,
} from '../constants/deep-research-surface.constants';
import { DeepResearchSurfaceKind } from '../enums/deep-research-surface-kind.enum';
import type {
  DeepResearchSurfaceMarker,
  DeepResearchSurfacePlan,
} from '../types/deep-research-surface.types';

const KINDS: ReadonlySet<string> = new Set(Object.values(DeepResearchSurfaceKind));

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function kindOf(value: unknown): DeepResearchSurfaceKind | null {
  return typeof value === 'string' && KINDS.has(value) ? (value as DeepResearchSurfaceKind) : null;
}

/** The marker a surface run puts on its user message, or null for any other message. */
export function readSurfaceMarker(metadata: unknown): DeepResearchSurfaceMarker | null {
  const raw = asRecord(Reflect.get(asRecord(metadata) ?? {}, DEEP_RESEARCH_SURFACE_METADATA_KEY));
  const kind = kindOf(raw?.['kind']);
  const cardId = raw?.['cardId'];
  return kind === null || typeof cardId !== 'string' ? null : { kind, cardId };
}

/** The plan on a card's `deepResearch` metadata, or null for a card of normal chat. */
export function readSurfacePlan(deepResearchMeta: unknown): DeepResearchSurfacePlan | null {
  const raw = asRecord(
    Reflect.get(asRecord(deepResearchMeta) ?? {}, DEEP_RESEARCH_SURFACE_PLAN_KEY),
  );
  const kind = kindOf(raw?.['kind']);
  const request = asRecord(raw?.['request']);
  const threadId = raw?.['threadId'];
  const userMessageId = raw?.['userMessageId'];
  return kind === null ||
    request === null ||
    typeof threadId !== 'string' ||
    typeof userMessageId !== 'string'
    ? null
    : { kind, threadId, userMessageId, request };
}
