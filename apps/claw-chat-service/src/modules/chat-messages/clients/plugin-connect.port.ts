import type {
  PlatformCandidates,
  PlatformCandidatesRequest,
  PluginConnectCreateRequest,
  PluginConnectCreateResult,
  PluginConnectWaitRequest,
  PluginConnectWaitResult,
} from '../types/plugin-connect.types';

/**
 * What chat needs to put a "connect this platform first" card in front of the user. An abstract class so it
 * is also the Nest injection token; tests hand the managers a fake.
 *
 *   POST /api/v1/internal/plugins/platforms/candidates          { userId, conversationId? }
 *   POST /api/v1/internal/plugins/connect-requests              { userId, slug, conversationId, messageId?, surface }
 *   POST /api/v1/internal/plugins/connect-requests/:id/wait     { userId, waitMs }
 *
 * Every call carries the service credential and the owner's id; plugin-service scopes every lookup by it.
 */
export abstract class PluginConnectPort {
  /** Throws when plugin-service cannot answer; the turn then goes on as it would without platforms. */
  abstract candidates(request: PlatformCandidatesRequest): Promise<PlatformCandidates>;
  /** Throws when plugin-service cannot answer. A refusal that means "do not ask" is `SKIPPED`, not a throw. */
  abstract create(request: PluginConnectCreateRequest): Promise<PluginConnectCreateResult>;
  /** Throws when plugin-service cannot answer; the wait then ends as unavailable. */
  abstract wait(request: PluginConnectWaitRequest): Promise<PluginConnectWaitResult>;
}
