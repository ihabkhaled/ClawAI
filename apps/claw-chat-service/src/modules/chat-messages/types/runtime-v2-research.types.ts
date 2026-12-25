import type { ChatMessagesService } from '../services/chat-messages.service';

/**
 * The members of the ordinary chat research path an agent run reuses. `keepsOffTheWeb` is the one connected-app
 * check, so an agent run and a chat decide alike.
 */
export type RuntimeV2ResearchRunner = Pick<
  ChatMessagesService,
  'runResearchForIntent' | 'buildResearchMetadata'
> & { keepsOffTheWeb: ChatMessagesService['keepsOffTheWeb'] };

/**
 * What a run's research ended as; stored on its first user message so it never runs twice. `withheld`: the run can
 * write, so nothing was searched.
 */
export type RuntimeV2ResearchOutcome = 'done' | 'failed' | 'not-needed' | 'withheld';
