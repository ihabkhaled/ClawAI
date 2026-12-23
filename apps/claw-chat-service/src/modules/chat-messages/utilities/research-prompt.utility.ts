// Shared helper for every orchestration manager that already gathers web
// research evidence (via `ResearchEnricherManager.enrich` /
// `enrichForOrchestration`) and needs it folded into an `AssembledContext`:
// Compare/Parallel, Consensus and Escalation call this directly before their
// lane fan-out; the 7 lab modes (Repair, Decompose, Best-of-N, Verifier,
// Pipeline, Cost-Ensemble, Role Pack) reach it indirectly, by passing
// `researchEvidenceInstruction` to `ChatContextGatewayManager.build`, which
// calls this function itself. Either way every caller gets the identical
// merge behaviour and the identical grounding signal.
//
// Previously each manager carried its own byte-identical copy of this six-line
// merge (or, for the 7 lab modes, merged the evidence as a plain
// `personaInstruction`) and NONE of them set `researchGroundingInjected`, so
// `ContextAssemblyManager.hasResearchGrounding` never fired for these modes
// and the final-user-turn reminder (`withResearchGrounding`) that
// `formatResearchBlock`'s own history required for small local models was
// silently skipped on every orchestration lane. See the field's doc comment
// in `context.types.ts`.

import { CITABLE_SOURCE_PATTERN } from '../constants/research-grounding.constants';
import { raiseTaint } from './plugin-taint.utility';
import { type AssembledContext } from '../types/context.types';
import { linkedLanguageNoteFields } from './media-link-block.utility';

/**
 * The highest source number the model of this turn can cite: the evidence the chat block numbers, and every numbered
 * fence a lane's evidence or a follow-up search put in the system prompt. 0 when there is nothing to cite.
 */
export function highestCitableSourceNumber(context: AssembledContext): number {
  const prompts = [context.systemPrompt ?? '', context.systemPromptTail ?? ''];
  return prompts
    .flatMap((prompt) => [...prompt.matchAll(CITABLE_SOURCE_PATTERN)])
    .reduce(
      (highest, match) => Math.max(highest, Number(match[1])),
      context.researchEvidence?.length ?? 0,
    );
}

export function hasGithubRepositoryEvidence(urls: readonly string[]): boolean {
  return urls.some((rawUrl) => {
    try {
      const url = new URL(rawUrl);
      const host = url.hostname.toLowerCase().replace(/^www\./u, '');
      const pathSegments = url.pathname.split('/').filter(Boolean);
      return host === 'github.com' && pathSegments.length >= 2;
    } catch {
      return false;
    }
  });
}

export function injectResearchEvidenceIntoContext(
  context: AssembledContext,
  evidence: string,
): AssembledContext {
  if (evidence.length === 0) {
    return context;
  }
  const trimmedPrompt = (context.systemPrompt ?? '').trim();
  const nextSystemPrompt = trimmedPrompt.length > 0 ? `${evidence}\n\n${trimmedPrompt}` : evidence;
  // Web text is in the prompt: the run's flag is raised, so every later step and the next turn start tainted (N1).
  return raiseTaint({
    ...context,
    systemPrompt: nextSystemPrompt,
    researchGroundingInjected: true,
    // Compare/Consensus/Escalation and the labs never go through
    // `ContextAssemblyManager`'s own linked-media fields for THEIR research (it is gathered by
    // `ResearchEnricherManager` and merged here instead), so the current turn's language note has to be
    // set on this path too, or a crawled page's language can outweigh the user's own words (2026-12-04:
    // an English link answered in Arabic — the same failure, for a web page instead of a linked video).
    ...(context.linkedLanguageNote === undefined
      ? linkedLanguageNoteFields(context.threadMessages)
      : {}),
  });
}
