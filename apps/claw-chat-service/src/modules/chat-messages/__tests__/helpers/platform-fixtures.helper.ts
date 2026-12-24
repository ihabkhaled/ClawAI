import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import type { AssembledContext } from '../../types/context.types';
import type {
  PlatformCandidate,
  PlatformCandidates,
  PluginConnectCard,
} from '../../types/plugin-connect.types';

export const USER_ID = 'user-1';
export const THREAD_ID = 'thread-1';
export const MESSAGE_ID = 'message-1';
export const GIT_INSTALL = '11111111-1111-4111-8111-111111111111';
export const CAL_INSTALL = '22222222-2222-4222-8222-222222222222';
export const NEW_INSTALL = '33333333-3333-4333-8333-333333333333';
export const REQUEST_ID = '44444444-4444-4444-8444-444444444444';

export const GITHUB: PlatformCandidate = {
  slug: 'github',
  name: 'GitHub',
  summary: 'Repositories, issues and pull requests',
  iconKey: 'github',
  category: 'dev',
  authKind: 'OAUTH2_PKCE',
  connected: true,
  installId: GIT_INSTALL,
};
export const CALENDAR: PlatformCandidate = {
  slug: 'google-calendar',
  name: 'Google Calendar',
  summary: 'Events and meetings',
  iconKey: 'calendar',
  category: 'work',
  authKind: 'OAUTH2_PKCE',
  connected: false,
};

export function candidateList(
  candidates: PlatformCandidate[] = [GITHUB, CALENDAR],
): PlatformCandidates {
  return { candidates, maxPerTurn: 3, requestTtlMs: 600_000 };
}

export function turnContext(overrides: Partial<AssembledContext> = {}): AssembledContext {
  return {
    userId: USER_ID,
    systemPrompt: 'Be brief.',
    threadMessages: [],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    platformSurface: ChatSurface.CHAT,
    ...overrides,
  } as unknown as AssembledContext;
}

export function cardOf(overrides: Partial<PluginConnectCard> = {}): PluginConnectCard {
  return {
    requestId: REQUEST_ID,
    slug: 'google-calendar',
    name: 'Google Calendar',
    iconKey: 'calendar',
    authKind: 'OAUTH2_PKCE',
    reason: 'NEEDS_INSTALL',
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    options: { connect: true, notNow: true, neverSuggest: true },
    ...overrides,
  };
}
