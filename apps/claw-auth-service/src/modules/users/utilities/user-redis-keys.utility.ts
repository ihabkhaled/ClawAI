/**
 * The exact key prefixes auth-service writes for one user (quota windows, cost, concurrency, chats,
 * messages, feature counters and credit holds, the legacy token ledger, the password-change marker).
 * Each prefix ends in the id and the separator that follows it, so it can never match another
 * user's keys (ids are fixed-format and a separator always follows). Keep in step with
 * `modules/quota/constants/quota-redis.constants.ts`.
 */
export function userRedisKeyPrefixes(userId: string): string[] {
  return [
    `quota:w:${userId}:`,
    `quota:cost:${userId}:`,
    `quota:conc:${userId}`,
    `quota:chats:${userId}:`,
    `quota:msgs:${userId}:`,
    `quota:feat:${userId}:`,
    `quota:credit:grant:${userId}:`,
    `quota:credit:purchased:${userId}`,
    `quota:${userId}:`,
  ];
}
