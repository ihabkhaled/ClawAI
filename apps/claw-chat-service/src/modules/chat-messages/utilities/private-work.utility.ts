import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  PRIVATE_OBJECT_PATTERNS,
  PRIVATE_REPOSITORY_PATTERNS,
} from '../constants/private-work.constants';
import type { PlatformCandidate } from '../types/plugin-connect.types';
import { hasName, namesProduct } from './platform-names.utility';

/**
 * Whether the words point at the user's own work in a connected app: the app by name, a repository, or an own or
 * numbered object. No model is asked, because it decides before anything may leave for a search.
 */
export function namesPrivateWork(text: string, connected: readonly PlatformCandidate[]): boolean {
  const lower = text.toLocaleLowerCase();
  const named = connected.some(
    (candidate) =>
      namesProduct(lower, candidate.name) ||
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
