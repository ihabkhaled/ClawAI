// JUDGE's units and the rule that decides whether enough of the panel answered.

import { createHash } from 'node:crypto';

import type { HighlightUnitTally, UnitSpec } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_JUDGE_BATCH_SIZE,
  HIGHLIGHT_JUDGE_MAX_LOST_BATCHES,
  HIGHLIGHT_JUDGE_MIN_BATCH_SHARE,
  HIGHLIGHT_JUDGE_SHARE_EPSILON,
  HIGHLIGHT_JUDGE_UNIT_PATTERN,
} from '../constants/highlight-judge.constants';
import type { HighlightQuorum } from '../types/highlight-selection.types';

export function highlightJudgeUnitKey(position: number, batch: number): string {
  return `model:${String(position)}:batch:${String(batch)}`;
}

/** The pick a judge unit belongs to, or null for any other unit. */
export function highlightJudgePosition(unitKey: string): number | null {
  const match = HIGHLIGHT_JUDGE_UNIT_PATTERN.exec(unitKey);
  return match === null ? null : Number(match[1]);
}

/**
 * Every judge sees the candidates in its own order, so no position in a list is favoured by the
 * whole panel. The order comes from the job and the pick, so a resumed job plans the same batches.
 */
export function shuffleHighlightKeys(
  keys: readonly string[],
  jobId: string,
  position: number,
): string[] {
  const order = new Map(
    keys.map((key) => [
      key,
      createHash('sha256')
        .update(`${jobId}:${String(position)}:${key}`)
        .digest('hex'),
    ]),
  );
  return [...keys].sort((first, second) =>
    (order.get(first) ?? '').localeCompare(order.get(second) ?? ''),
  );
}

/** One unit per pick and batch, one batch of every pick before the next, so they advance together. */
export function planHighlightJudgeUnits(
  jobId: string,
  positions: readonly number[],
  candidateKeys: readonly string[],
): UnitSpec[] {
  const batches = Math.ceil(candidateKeys.length / HIGHLIGHT_JUDGE_BATCH_SIZE);
  const orders = positions.map((position) => ({
    position,
    keys: shuffleHighlightKeys(candidateKeys, jobId, position),
  }));
  return Array.from({ length: batches }, (_unused, batch) =>
    orders.map(({ position, keys }) => ({
      unitKey: highlightJudgeUnitKey(position, batch),
      phase: HIGHLIGHT_FIRST_PHASE,
      input: {
        position,
        candidateKeys: keys.slice(
          batch * HIGHLIGHT_JUDGE_BATCH_SIZE,
          (batch + 1) * HIGHLIGHT_JUDGE_BATCH_SIZE,
        ),
      },
    })),
  ).flat();
}

/** How many of its own batches a pick must finish: never none. */
function neededBatches(total: number): number {
  const byShare = Math.ceil(
    total * HIGHLIGHT_JUDGE_MIN_BATCH_SHARE - HIGHLIGHT_JUDGE_SHARE_EPSILON,
  );
  return Math.max(1, Math.min(byShare, total - HIGHLIGHT_JUDGE_MAX_LOST_BATCHES));
}

/**
 * A pick qualifies when at least 90% of ITS OWN batches are done, or it lost at most one of them;
 * it stays viable while that is still possible. `units` may hold unfinished units (not failed, not
 * done).
 */
export function highlightQuorum(
  units: readonly Pick<HighlightUnitTally, 'unitKey' | 'failed' | 'result'>[],
): HighlightQuorum {
  const picks = new Map<number, { total: number; failed: number; done: number }>();
  for (const unit of units) {
    const position = highlightJudgePosition(unit.unitKey);
    if (position === null) continue;
    const tally = picks.get(position) ?? { total: 0, failed: 0, done: 0 };
    tally.total += 1;
    if (unit.failed) tally.failed += 1;
    else if (unit.result !== null) tally.done += 1;
    picks.set(position, tally);
  }
  const qualified: number[] = [];
  const viable: number[] = [];
  for (const [position, tally] of picks) {
    const needed = neededBatches(tally.total);
    if (tally.done >= needed) qualified.push(position);
    if (tally.total - tally.failed >= needed) viable.push(position);
  }
  return { qualified, viable };
}
