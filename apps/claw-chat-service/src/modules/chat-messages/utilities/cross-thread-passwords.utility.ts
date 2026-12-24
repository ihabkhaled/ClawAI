import type { CrossThreadMessageRow } from '../types/cross-thread-retrieval.types';
import { redactArchiveHistory } from './archive-history.utility';

/**
 * Another chat's messages as a model may read them (ADR-312): every file password in them hidden, one
 * chat at a time, because what marks a reply as a password is the question our own message asked before it.
 */
export function withoutPasswords(rows: readonly CrossThreadMessageRow[]): CrossThreadMessageRow[] {
  const threads = new Map<string, CrossThreadMessageRow[]>();
  for (const row of rows) {
    threads.set(row.threadId, [...(threads.get(row.threadId) ?? []), row]);
  }
  const readable = new Map<string, string>();
  for (const thread of threads.values()) {
    const oldestFirst = [...thread].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    for (const message of redactArchiveHistory(oldestFirst.map(({ stored }) => stored))) {
      readable.set(message.id, message.content);
    }
  }
  return rows.map((row) => ({ ...row, content: readable.get(row.messageId) ?? row.content }));
}
