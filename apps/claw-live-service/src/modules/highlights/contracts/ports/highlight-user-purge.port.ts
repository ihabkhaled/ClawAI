/**
 * Removes everything Highlight Studio holds for a deleted account: jobs, clips and files, YouTube
 * links (the Google refresh token is revoked), pending uploads and per-user quota rows. The
 * immutable money and rights rows stay. Provided by retention under HIGHLIGHT_USER_PURGE_PORT.
 *
 * It is called from Live's own `DeletionService.handleUserDeleted`, the single `user.deleted`
 * subscriber of live-service. A second subscriber is not an option: every subscriber of one
 * pattern in a service shares one RabbitMQ queue (`claw.live.live-service.user.deleted`), so a
 * second handler would receive about half of the deletions, and the broker-reconnect
 * re-subscription keeps only the first handler per pattern.
 *
 * The call order is fixed: Live's own deletion first, then this port. An absent port (the retention
 * package has not landed, or this process does not run it) changes nothing for Live. A port that
 * throws never undoes or skips Live's deletion, which is already committed; the event then fails so
 * the broker redelivers it (three retries, then the dead-letter queue) and both halves run again.
 *
 * Idempotent: a redelivered event finds nothing left. Throw only for an error a retry can fix; an
 * unreachable Google (token revoke) is logged and left to the token's own expiry, never thrown.
 */
export type HighlightUserPurgePort = {
  purgeUser(userId: string): Promise<void>;
};
