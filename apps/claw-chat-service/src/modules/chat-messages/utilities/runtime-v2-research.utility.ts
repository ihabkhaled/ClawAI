import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  RUNTIME_V2_NO_WEB_RESULTS_NOTE,
  RUNTIME_V2_RESEARCH_WITHHELD_NOTE,
} from '../constants/runtime-v2-research.constants';
import type { RuntimeV2ResearchRequest } from '../types/runtime-v2-research-request.types';
import type { RuntimeV2RunCarriers } from '../types/runtime-v2-run-carriers.types';

// The modes an agent run can host. Deep research is refused at the start.
const HOSTED_MODES: ReadonlySet<unknown> = new Set([
  ResearchMode.SEARCH,
  ResearchMode.SEARCH_FETCH,
  ResearchMode.SEARCH_EXTRACT,
  ResearchMode.AUTO,
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The research still to be done for a run; null when none was asked for or it was already done. */
export function storedResearchRequest(metadata: unknown): RuntimeV2ResearchRequest | null {
  const stored = asRecord(metadata);
  if (stored === null || stored['runtimeV2Research'] !== undefined) return null;
  const mode = stored['researchMode'];
  if (!HOSTED_MODES.has(mode)) return null;
  const providerId = stored['researchProviderId'];
  const fileIds = stored['fileIds'];
  const parentThreadId = stored['parentThreadId'];
  return {
    mode: mode as ResearchMode,
    readOnly: stored['readOnly'] === true,
    ...(typeof providerId === 'string' ? { providerId } : {}),
    ...(typeof parentThreadId === 'string' ? { parentThreadId } : {}),
    ...(Array.isArray(fileIds)
      ? { fileIds: fileIds.filter((id): id is string => typeof id === 'string') }
      : {}),
  };
}

/**
 * Research was asked for and the run has nothing from the web: it failed, or (for a mode that always searches) no
 * outcome was ever stored.
 */
export function hasNoWebResults(metadata: unknown): boolean {
  const stored = asRecord(metadata);
  if (stored === null || !HOSTED_MODES.has(stored['researchMode'])) return false;
  const outcome = stored['runtimeV2Research'];
  return outcome === undefined
    ? stored['researchMode'] !== ResearchMode.AUTO && stored['research'] === undefined
    : outcome === 'failed';
}

/** Research was asked for by a run that can write. */
export function isResearchWithheld(metadata: unknown): boolean {
  return asRecord(metadata)?.['runtimeV2Research'] === 'withheld';
}

function researchNoteFor(carriers: RuntimeV2RunCarriers): string | null {
  if (carriers.webResearchWithheld === true) return RUNTIME_V2_RESEARCH_WITHHELD_NOTE;
  return carriers.noWebResults === true ? RUNTIME_V2_NO_WEB_RESULTS_NOTE : null;
}

/** The context with the honest note; the same object when there is nothing to say. */
export function withResearchNote<T extends { systemPrompt: string | null }>(
  context: T,
  carriers: RuntimeV2RunCarriers,
): T {
  const note = researchNoteFor(carriers);
  if (note === null) return context;
  return {
    ...context,
    systemPrompt: [context.systemPrompt, note]
      .filter((value): value is string => value !== null)
      .join('\n\n'),
  };
}
