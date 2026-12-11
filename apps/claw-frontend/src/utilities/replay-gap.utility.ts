import { REPLAY_GAP_STAGE_ID } from '@/constants/sse.constants';
import { OrchestrationStageStatus, StreamEventType } from '@/enums';
import type { LaneStreamMap } from '@/types/chat.types';
import type { OrchestrationStage } from '@/types/orchestration.types';
import type { ReplayGapDetector } from '@/types/replay-gap.types';

/**
 * Every consumer of the chat stream asks this whether it has a hole (ADR-287).
 *
 * The server's marker says "frames up to N are gone". That is only a loss for a
 * reader that had not already got that far, so the highest sequence seen on the
 * connection is what decides: a reader that was caught up keeps its text.
 */
export function createReplayGapDetector(): ReplayGapDetector {
  let seenThrough = 0;
  return (frame) => {
    const sequence = frame.sequence ?? 0;
    const isGap = frame.type === StreamEventType.REPLAY_TRUNCATED && sequence > seenThrough;
    seenThrough = Math.max(seenThrough, sequence);
    return isGap;
  };
}

/** A lab timeline with missing frames says so in one row, however many gaps there were. */
export function appendReplayGapStage(
  stages: OrchestrationStage[],
  label: string,
): OrchestrationStage[] {
  return [
    ...stages.filter((stage) => stage.id !== REPLAY_GAP_STAGE_ID),
    { id: REPLAY_GAP_STAGE_ID, label, status: OrchestrationStageStatus.Done },
  ];
}

/** Drops every lane's live text: with a hole in it, it must not be shown as the answer. */
export function markLanesIncomplete(lanes: LaneStreamMap): LaneStreamMap {
  return Object.fromEntries(
    Object.entries(lanes).map(([key, lane]) => [
      key,
      { ...lane, content: '', reasoning: '', isIncomplete: true },
    ]),
  );
}
