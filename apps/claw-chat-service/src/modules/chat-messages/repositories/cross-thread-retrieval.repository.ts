import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable, Logger } from '@nestjs/common';
import { withRelation } from '@claw/shared-utilities';
import { CachedSettingsReader } from '@claw/shared-settings';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  CROSS_THREAD_MESSAGE_SCAN_LIMIT,
  CROSS_THREAD_MIN_MESSAGES_PER_THREAD,
  CROSS_THREAD_SCAN_PER_TERM,
  CROSS_THREAD_SECONDARY_TERM_WEIGHT,
} from '../constants/cross-thread-retrieval.constants';
import {
  type CrossThreadCandidate,
  type CrossThreadMessageRow,
  type TermHit,
} from '../types/cross-thread-retrieval.types';
import { escapeLikePattern } from '../../../common/utilities/like-pattern.utility';
import { findUnusedReplyIds } from '../utilities/reply-choice.utility';

/**
 * Reads a user's OTHER conversations.
 *
 * Every method here takes `userId` and filters on it, and that is not
 * defensive style — it is the entire security boundary of this feature. A
 * cross-thread query that forgets its owner filter does not return slightly
 * wrong results; it returns another customer's conversation. There is no
 * method on this class that can be called without a userId, and none that
 * accepts a thread id without also proving ownership in the same WHERE clause.
 */
@Injectable()
export class CrossThreadRetrievalRepository {
  private readonly logger = new Logger(CrossThreadRetrievalRepository.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings?: CachedSettingsReader,
  ) {}

  /**
   * The root of the branch family `threadId` belongs to — its own id when it is
   * not a branch. Null when the thread is not this user's.
   */
  async findBranchRoot(userId: string, threadId: string): Promise<string | null> {
    const row = await this.prisma.orm.public.ChatThread.where({ id: threadId, userId })
      .select('id', 'branchRootThreadId')
      .first();
    return row === null ? null : (row.branchRootThreadId ?? row.id);
  }

  /**
   * Every thread in one branch family: the root and everything branched from
   * it at any depth. These are alternate futures of ONE conversation, so none
   * of them may feed another as "a previous chat" — a branch that could read
   * its source would read what was said there AFTER the fork.
   */
  async findBranchFamilyIds(userId: string, rootThreadId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.ChatThread.where({ userId })
      .where((thread) => or(thread.id.eq(rootThreadId), thread.branchRootThreadId.eq(rootThreadId)))
      .select('id')
      .all();
    return rows.map((row) => row.id);
  }

  /**
   * Stage 1 — which of the user's other threads are worth reading.
   *
   * Searches message CONTENT, not just thread titles. Title-only ranking was
   * the first implementation and it measured badly the moment it met a real
   * thread: a title is auto-derived from the opening turn, is often absent, and
   * can be renamed to anything, so a conversation that spent forty turns on
   * MERIDIAN-88 could carry a title that never mentions it. The evidence that a
   * thread is about something is in the thread.
   *
   * Archived threads are excluded — archiving is the user saying "I am done
   * with this", and quietly resurrecting it as context contradicts that.
   * Deleted threads cannot appear: messages cascade on delete, so a removed
   * conversation leaves nothing for retrieval to find.
   */
  async findCandidateThreads(
    userId: string,
    excludeThreadIds: readonly string[],
    terms: readonly string[],
  ): Promise<CrossThreadCandidate[]> {
    if (terms.length === 0) return [];

    // One bounded slice per term, never a single shared window. A term that
    // matches half the account used to fill that window on its own and evict
    // the rare term that identifies the right thread, because the window is
    // ordered by recency and recency has nothing to do with relevance.
    const slices = await Promise.all(
      terms.map(async (term) =>
        this.prisma.orm.public.ChatMessage.where((message) =>
          and(
            // A chat that turned memory or "use relevant previous chats" off
            // is not a SOURCE for other chats either (SEC-006) — the switch
            // used to guard only what the chat itself read.
            message.thread.some((thread) =>
              and(
                thread.userId.eq(userId),
                thread.isArchived.eq(false),
                thread.useMemory.eq(true),
                thread.useCrossThreadContext.eq(true),
                thread.id.notIn([...excludeThreadIds]),
              ),
            ),
            message.role.in(['USER', 'ASSISTANT']),
            message.content.ilike(`%${escapeLikePattern(term)}%`),
          ),
        )
          .select('threadId')
          .include('thread', (thread) => thread.select('title', 'updatedAt'))
          .orderBy((message) => message.createdAt.desc())
          .limit(CROSS_THREAD_SCAN_PER_TERM)
          .all(),
      ),
    );

    // Inverse frequency, continuously. A binary rare/common split cannot
    // separate a word used twice in the account from one used thirty times,
    // and that distinction is the whole signal: the first identifies one
    // conversation, the second identifies this question's own phrasing.
    const weightOf = (hits: number): number => 1 / Math.log2(2 + hits);

    const byThread = new Map<string, { row: TermHit; best: number; total: number }>();
    let scanned = 0;
    for (const slice of slices.map((hits) => hits.map((hit) => withRelation(hit, 'thread')))) {
      scanned += slice.length;
      const weight = weightOf(slice.length);
      for (const threadId of new Set(slice.map((hit) => hit.threadId))) {
        const row = slice.find((hit) => hit.threadId === threadId);
        if (row === undefined) continue;
        const existing = byThread.get(threadId);
        if (existing === undefined) {
          byThread.set(threadId, { row, best: weight, total: weight });
          continue;
        }
        existing.best = Math.max(existing.best, weight);
        existing.total += weight;
      }
    }

    // No cut and no ordering here. Ranking needs recency, and recency lives in
    // the manager with the rest of the scoring — a repository that also ranked
    // would decide which threads the scorer is allowed to consider, which is
    // how the answering thread came to be dropped before anything read it.
    // Ranked by the RAREST term a thread matched, with everything else only
    // breaking ties. How MANY terms a thread matched measures how much of the
    // question it repeats, and the conversation holding the answer repeats
    // none of it.
    const candidates: CrossThreadCandidate[] = [...byThread.values()].map((entry) => ({
      threadId: entry.row.threadId,
      title: entry.row.thread.title,
      updatedAt: entry.row.thread.updatedAt,
      termRarity: entry.best + CROSS_THREAD_SECONDARY_TERM_WEIGHT * entry.total,
    }));
    this.logger.debug(
      `findCandidateThreads: ${String(candidates.length)} candidates from ${String(scanned)} hits across ${String(terms.length)} terms for user=${userId}`,
    );
    return candidates;
  }

  /**
   * Stage 2 — recent messages from threads already proven to belong to the user.
   *
   * The ownership filter is repeated here rather than trusted from stage 1. The
   * thread ids arrive as an array from a caller, and a caller is exactly the
   * place a bug can substitute an id; re-proving ownership in the same query
   * costs one join condition and removes the whole class of mistake.
   */
  async findMessagesForThreads(
    userId: string,
    threadIds: readonly string[],
  ): Promise<CrossThreadMessageRow[]> {
    if (threadIds.length === 0) return [];
    // Split evenly and read each thread separately. One `take` shared across
    // threads and ordered by recency hands the whole window to whichever
    // conversation was busiest — the same defect the candidate scan had, one
    // stage later.
    const perThread = Math.max(
      CROSS_THREAD_MIN_MESSAGES_PER_THREAD,
      Math.floor(CROSS_THREAD_MESSAGE_SCAN_LIMIT / threadIds.length),
    );
    const unused = await findUnusedReplyIds(this.prisma, this.settings, {
      threadIds,
      ownerUserId: userId,
    });
    const slices = await Promise.all(
      threadIds.map(async (threadId) =>
        this.prisma.orm.public.ChatMessage.where({ threadId })
          .where((message) =>
            and(message.thread.some({ userId }), message.role.in(['USER', 'ASSISTANT'])),
          )
          .with((query) => unused.length > 0 && query.where((message) => message.id.notIn(unused)))
          .include('thread', (thread) => thread.select('title'))
          .orderBy((message) => message.createdAt.desc())
          .limit(perThread)
          .all(),
      ),
    );
    return slices.flat().map((row) => {
      const { thread, ...stored } = withRelation(row, 'thread');
      return {
        messageId: stored.id,
        threadId: stored.threadId,
        threadTitle: thread.title,
        role: stored.role,
        content: stored.content,
        createdAt: stored.createdAt,
        stored,
      };
    });
  }
}
