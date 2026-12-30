import { ClawEffortProfile } from '@claw/shared-types';

import type { RuntimeV2RunCarriers } from '../types/runtime-v2-run-carriers.types';
import { hasNoWebResults, isResearchWithheld } from './runtime-v2-research.utility';

/** The gateway request part for the run's workspace context: nothing at all when the run has none. */
export function workspaceContextPart(carriers: RuntimeV2RunCarriers): {
  workspaceContext?: string;
} {
  return carriers.workspaceContext === undefined
    ? {}
    : { workspaceContext: carriers.workspaceContext };
}

/** The context marked read-only for the loop's choke point; the same object when the run is not read-only. */
export function withRunReadOnly<T extends object>(
  context: T,
  carriers: RuntimeV2RunCarriers,
): T & { runReadOnly?: boolean } {
  return carriers.readOnly ? { ...context, runReadOnly: true } : context;
}

/**
 * What the run's first user message holds for the loop: its read-only promise and its workspace context.
 *
 * Fail closed: a run start always stores an object, so a message that cannot be found, or whose metadata is not an
 * object, is read-only. So is any `readOnly` value other than `false`: only a start that stored none may write.
 */
export function readRunCarriers(
  message: { readonly metadata: unknown } | null | undefined,
): RuntimeV2RunCarriers {
  if (message === null || message === undefined) return { readOnly: true };
  const metadata = message.metadata;
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    return { readOnly: true };
  }
  const stored = metadata as Record<string, unknown>;
  const context = stored['workspaceContext'];
  const effort = Object.values(ClawEffortProfile).find(
    (value) => value === stored['effortProfile'],
  );
  const readOnly = stored['readOnly'] !== undefined && stored['readOnly'] !== false;
  return {
    readOnly,
    ...(readOnly && stored['chatTurn'] === true ? { chatTurn: true as const } : {}),
    ...(readOnly && stored['chatTurn'] === true && stored['approvalCards'] === true
      ? { approvalCards: true as const }
      : {}),
    ...(typeof context === 'string' && context.length > 0 ? { workspaceContext: context } : {}),
    ...(hasNoWebResults(metadata) ? { noWebResults: true as const } : {}),
    ...(isResearchWithheld(metadata) ? { webResearchWithheld: true as const } : {}),
    ...(effort === undefined ? {} : { effortProfile: effort }),
    ...(stored['outsideReading'] === true ? { outsideReading: true as const } : {}),
    ...fileNotesPart(stored['runtimeFileNotes']),
  };
}

function fileNotesPart(value: unknown): { fileNotes?: Record<string, string> } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const notes = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  return notes.length === 0 ? {} : { fileNotes: Object.fromEntries(notes) };
}
