// A judge's reply turned into votes. It is untrusted: unknown and repeated ids, categories outside
// the allowed list, seconds outside the clip and links or markup never get through. A candidate the
// judge did not score has no vote; a missing score is never a zero. Nothing here can change a
// setting, a visibility, a price, a path or an account: only these fields are read.

import { type HighlightCategory, HighlightModerationFlag } from '@claw/shared-types';
import type { z } from 'zod';

import { isInLanguage } from '../../../../common/utilities/language.utility';
import { HIGHLIGHT_VOTE_MAX_WHY_CHARS } from '../../contracts/constants/highlight-schema.constants';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_JUDGE_EVIDENCE_SLACK_MS,
  HIGHLIGHT_JUDGE_MAX_EVIDENCE_SECONDS,
  HIGHLIGHT_JUDGE_MAX_REPLY_ITEMS,
  HIGHLIGHT_JUDGE_MIN_SCORED_SHARE,
} from '../constants/highlight-judge.constants';
import { HIGHLIGHT_BETTER_EDGE_MAX_MOVE_MS } from '../constants/highlight-ranking.constants';
import {
  highlightJudgeEnvelopeSchema,
  highlightJudgeItemSchema,
} from '../schemas/highlight-judge-reply.schema';
import type {
  HighlightJudgeEnvelope,
  HighlightJudgeItem,
  HighlightJudgeReplyContext,
  HighlightJudgeVote,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import { highlightWhyWithoutIds } from './highlight-judge-why.utility';

function whole(score: number): number {
  return Math.round(score);
}

function flagsOf(flags: readonly string[]): HighlightModerationFlag[] {
  const known = flags.flatMap((flag) => toEnumMember(HighlightModerationFlag, flag) ?? []);
  return [...new Set(known)];
}

/** A suggested edge close enough to the cut to be a move of this clip, in milliseconds. */
function betterEdge(second: number | null, current: number): number | null {
  if (second === null) return null;
  const ms = Math.round(second * 1_000);
  const moved = Math.abs(ms - current);
  return moved === 0 || moved > HIGHLIGHT_BETTER_EDGE_MAX_MOVE_MS ? null : ms;
}

function evidenceOf(seconds: readonly number[], candidate: HighlightStoredCandidate): number[] {
  const inside = seconds
    .map((second) => Math.round(second * 1_000))
    .filter(
      (ms) =>
        ms >= candidate.startMs - HIGHLIGHT_JUDGE_EVIDENCE_SLACK_MS &&
        ms <= candidate.endMs + HIGHLIGHT_JUDGE_EVIDENCE_SLACK_MS,
    );
  return [...new Set(inside)].slice(0, HIGHLIGHT_JUDGE_MAX_EVIDENCE_SECONDS);
}

function toVote(
  item: HighlightJudgeItem,
  candidate: HighlightStoredCandidate,
  context: HighlightJudgeReplyContext,
): HighlightJudgeVote {
  const category = toEnumMember<HighlightCategory>(
    Object.fromEntries(context.allowed.map((value) => [value, value])),
    item.category ?? '',
  );
  const why = highlightWhyWithoutIds(
    cleanHighlightText(item.why, HIGHLIGHT_VOTE_MAX_WHY_CHARS),
    context.batch.keys(),
  );
  const duplicate = item.duplicateOf;
  const knownDuplicate =
    duplicate !== null && duplicate !== candidate.candidateKey && context.batch.has(duplicate);
  return {
    candidateKey: candidate.candidateKey,
    candidateId: candidate.id,
    hook: whole(item.hook),
    payoff: whole(item.payoff),
    standalone: whole(item.standalone),
    categoryFit: whole(item.categoryFit),
    category,
    keep: item.keep,
    // Words in another language are not shown to the user as the reason.
    why: isInLanguage(why, context.language) ? why : '',
    flags: flagsOf(item.flags),
    betterStartMs: betterEdge(item.betterStartSec, candidate.startMs),
    betterEndMs: betterEdge(item.betterEndSec, candidate.endMs),
    // A judge that was sent no image of it cannot confirm what the frames show.
    framesSupport: context.imaged.has(candidate.candidateKey) ? item.framesSupport : null,
    duplicateOfKey: knownDuplicate ? duplicate : null,
    evidenceMs: evidenceOf(item.evidenceSec, candidate),
  };
}

/** One vote per known candidate of the batch; the first one wins, everything else is dropped. */
export function toHighlightJudgeVotes(
  items: readonly unknown[],
  context: HighlightJudgeReplyContext,
): HighlightJudgeVote[] {
  const votes = new Map<string, HighlightJudgeVote>();
  for (const raw of items.slice(0, HIGHLIGHT_JUDGE_MAX_REPLY_ITEMS)) {
    const item = highlightJudgeItemSchema.safeParse(raw);
    if (!item.success) continue;
    const candidate = context.batch.get(item.data.candidateId);
    if (candidate === undefined || votes.has(candidate.candidateKey)) continue;
    votes.set(candidate.candidateKey, toVote(item.data, candidate, context));
  }
  return [...votes.values()];
}

/**
 * The reply schema of one batch. It rejects a reply that scores fewer than half of the batch, so
 * the gateway asks once more; its output is accepted again when a stored reply is replayed.
 */
export function highlightJudgeReplySchema(
  candidateKeys: readonly string[],
): z.ZodType<HighlightJudgeEnvelope> {
  const wanted = new Set(candidateKeys);
  const needed = Math.max(1, Math.ceil(wanted.size * HIGHLIGHT_JUDGE_MIN_SCORED_SHARE));
  return highlightJudgeEnvelopeSchema.superRefine((reply, check) => {
    const scored = new Set(
      reply.scores.slice(0, HIGHLIGHT_JUDGE_MAX_REPLY_ITEMS).flatMap((raw) => {
        const item = highlightJudgeItemSchema.safeParse(raw);
        return item.success && wanted.has(item.data.candidateId) ? [item.data.candidateId] : [];
      }),
    );
    if (scored.size < needed) {
      check.addIssue({ code: 'custom', message: 'too few candidates of this batch are scored' });
    }
  });
}
