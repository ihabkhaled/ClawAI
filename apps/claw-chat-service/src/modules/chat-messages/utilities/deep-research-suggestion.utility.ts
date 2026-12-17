import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  DEEP_RESEARCH_CONTEXT_TURN_CHARS,
  DEEP_RESEARCH_CONTEXT_TURNS,
  DEEP_RESEARCH_SUGGESTION_MARKERS,
  DEEP_RESEARCH_SUGGESTION_METADATA_KEY,
  DEEP_RESEARCH_SUGGESTION_MIN_CHARS,
} from '../constants/deep-research.constants';
import { containsResearchMarker } from './research-marker-match.utility';

/**
 * The assistant metadata part that says "this question suits Deep research", which the interface shows as a button the
 * user must click. Never a start: nothing here asks research-service for anything. Only an AUTO turn gets it, only
 * when the switch is on, and only for a question that asks for that kind of study.
 */
export function deepResearchSuggestionPart(input: {
  enabled: boolean;
  researchMode: unknown;
  question: string;
}): Record<string, unknown> {
  return !input.enabled ||
    input.researchMode !== ResearchMode.AUTO ||
    input.question.trim().length < DEEP_RESEARCH_SUGGESTION_MIN_CHARS ||
    !containsResearchMarker(input.question, DEEP_RESEARCH_SUGGESTION_MARKERS)
    ? {}
    : { [DEEP_RESEARCH_SUGGESTION_METADATA_KEY]: { suggested: true } };
}

/** The last few turns, shortened, as the planner's context for a job started in the middle of a chat. */
export function contextSummaryOf(
  turns: ReadonlyArray<{ role: string; content: string }>,
): string | undefined {
  const recent = turns
    .filter((turn) => turn.role === 'USER' || turn.role === 'ASSISTANT')
    .slice(-DEEP_RESEARCH_CONTEXT_TURNS)
    .map(
      (turn) =>
        `${turn.role === 'USER' ? 'User' : 'Assistant'}: ${turn.content.slice(0, DEEP_RESEARCH_CONTEXT_TURN_CHARS)}`,
    );
  return recent.length === 0 ? undefined : recent.join('\n');
}
