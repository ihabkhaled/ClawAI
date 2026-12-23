import { PLATFORM_CARDS_SUPPORTED } from '@/constants/plugin-connect.constants';

/**
 * A chat send body with `platformCards: true` added: this client can draw the connect and approval
 * cards, so the server may pause the turn for one. Without the flag the server answers at once
 * with a notice. Applied in the chat repository, the one place every send goes through, so no
 * chat surface (normal, Compare, Consensus, Escalation, the labs) can forget it.
 */
export function withPlatformCards<T extends object>(body: T): T & { platformCards: boolean } {
  return { ...body, platformCards: PLATFORM_CARDS_SUPPORTED };
}
