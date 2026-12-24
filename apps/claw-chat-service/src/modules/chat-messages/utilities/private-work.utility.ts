import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  PRIVATE_NAME_NEIGHBOUR,
  PRIVATE_OBJECT_PATTERNS,
  PRIVATE_REPOSITORY_PATTERNS,
} from '../constants/private-work.constants';
import type { PlatformCandidate } from '../types/plugin-connect.types';

/** A connected app's name or slug standing as a word of its own ("make" is not in "makes"). */
function hasName(text: string, name: string): boolean {
  let from = text.indexOf(name);
  while (from >= 0) {
    const before = text[from - 1] ?? '';
    const after = text[from + name.length] ?? '';
    if (!PRIVATE_NAME_NEIGHBOUR.test(before) && !PRIVATE_NAME_NEIGHBOUR.test(after)) return true;
    from = text.indexOf(name, from + 1);
  }
  return false;
}

/**
 * Whether the words point at the user's own work in a connected app: the app by name, a repository, or an own or
 * numbered object. No model is asked, because it decides before anything may leave for a search.
 */
export function namesPrivateWork(text: string, connected: readonly PlatformCandidate[]): boolean {
  const lower = text.toLocaleLowerCase();
  const named = connected.some((candidate) =>
    [candidate.name, candidate.slug.replaceAll('-', ' ')].some(
      (name) => name.length >= 3 && hasName(lower, name.toLocaleLowerCase()),
    ),
  );
  return (
    named ||
    PRIVATE_REPOSITORY_PATTERNS.some((pattern) => pattern.test(text)) ||
    PRIVATE_OBJECT_PATTERNS.some((pattern) => pattern.test(text))
  );
}

/** A turn the platform loop answered, with research left on AUTO: no search of its own leaves for it. */
export function isAutoPlatformTurn(turn: {
  executed: { pluginCalls?: readonly unknown[] | undefined };
  latestUserMetadata: Record<string, unknown> | null;
}): boolean {
  return (
    turn.executed.pluginCalls !== undefined &&
    turn.latestUserMetadata?.['researchMode'] === ResearchMode.AUTO
  );
}
