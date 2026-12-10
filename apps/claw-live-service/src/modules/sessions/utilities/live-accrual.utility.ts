import { LiveHeartbeatState } from '../../../common/enums/live-heartbeat-state.enum';
import { LiveStatusCode } from '../../../common/enums/live-status-code.enum';
import { LiveRunStatus, LiveSessionState } from '../../../generated/prisma';
import {
  LIVE_ACCRUAL_CAP_MS,
  LIVE_ACCRUAL_REMAINDER_SLACK_MS,
  LIVE_DELAYED_TOLERANCE_MS,
  LIVE_HEARTBEAT_MAX_GAP_MS,
} from '../constants/live-session.constants';
import type {
  LiveAccrualInput,
  LiveAccrualResult,
  LiveRunAccrualView,
} from '../types/live-session.types';

/**
 * Whole seconds a PLAYING heartbeat accrues (architecture doc section 6).
 *
 * - First heartbeat, or a gap > 15 s since this session's previous one: 0.
 * - Starts from the (user, run) mark when it is at least this session's last
 *   heartbeat (minus the sub-second remainder): a second device on the same
 *   run then only adds wall time the first did not already count.
 * - Never counts time before the run's work started (`workingSince`): waiting is free.
 * - Capped at 15 s; the sub-second remainder is kept in the mark, not lost.
 */
export function computeAccrual(input: LiveAccrualInput): LiveAccrualResult {
  const { now, lastHeartbeatAt, accruedUntil } = input;
  if (lastHeartbeatAt === null || now - lastHeartbeatAt > LIVE_HEARTBEAT_MAX_GAP_MS) {
    return { seconds: 0, nextAccruedUntil: null };
  }
  const counted =
    accruedUntil !== null && accruedUntil >= lastHeartbeatAt - LIVE_ACCRUAL_REMAINDER_SLACK_MS
      ? accruedUntil
      : lastHeartbeatAt;
  const from = Math.max(counted, input.workingSince ?? counted);
  if (now <= from) return { seconds: 0, nextAccruedUntil: null };
  const delta = now - from;
  if (delta > LIVE_ACCRUAL_CAP_MS) {
    return { seconds: Math.floor(LIVE_ACCRUAL_CAP_MS / 1000), nextAccruedUntil: now };
  }
  const seconds = Math.floor(delta / 1000);
  return { seconds, nextAccruedUntil: from + seconds * 1000 };
}

/** The run is being watched live: its played intervals are this viewer's history. */
export function isRunLive(run: Pick<LiveRunAccrualView, 'status'> | null): boolean {
  return run?.status === LiveRunStatus.ACTIVE || run?.status === LiveRunStatus.DELAYED;
}

/**
 * Whether viewing time is billable now. Waiting is free (owner 2026-12-10): a worker must hold the
 * run (a live lease) AND have delivered a result in the last 20 s. A queued run, one still
 * downloading or being scanned, and one waiting for a new worker after a restart bill nothing.
 */
export function isRunAccruing(
  run: Pick<LiveRunAccrualView, 'status' | 'lastWorkAt' | 'leaseExpiresAt'> | null,
  now: number,
): boolean {
  const lastWork = run?.lastWorkAt?.getTime() ?? null;
  const leasedUntil = run?.leaseExpiresAt?.getTime() ?? null;
  return (
    isRunLive(run) &&
    leasedUntil !== null &&
    leasedUntil > now &&
    lastWork !== null &&
    now - lastWork <= LIVE_DELAYED_TOLERANCE_MS
  );
}

/** The session state after a heartbeat: play/pause toggles only between the viewing states. */
export function nextStateForBeat(
  current: LiveSessionState,
  beat: LiveHeartbeatState,
): LiveSessionState {
  if (beat === LiveHeartbeatState.PAUSED) {
    const pausable: LiveSessionState[] = [
      LiveSessionState.CONNECTING,
      LiveSessionState.ACTIVE,
      LiveSessionState.GRACE,
    ];
    return pausable.includes(current) ? LiveSessionState.PAUSED : current;
  }
  const resumable: LiveSessionState[] = [LiveSessionState.CONNECTING, LiveSessionState.PAUSED];
  return resumable.includes(current) ? LiveSessionState.ACTIVE : current;
}

/** The status code a viewer is shown for a session state and its run. */
export function statusCodeFor(
  state: LiveSessionState,
  run: Pick<LiveRunAccrualView, 'status'> | null,
): LiveStatusCode {
  // A failed run produces nothing more, whatever the session was doing; only a closed session reads as completed.
  const closed = state === LiveSessionState.DETACHED || state === LiveSessionState.UNSUPPORTED;
  if (run?.status === LiveRunStatus.FAILED && !closed) return LiveStatusCode.FAILED;
  if (state === LiveSessionState.ACTIVE) {
    if (run?.status === LiveRunStatus.ENDED) return LiveStatusCode.ENDED;
    return run?.status === LiveRunStatus.DELAYED
      ? LiveStatusCode.DELAYED
      : LiveStatusCode.ANALYZING;
  }
  const byState = new Map<LiveSessionState, LiveStatusCode>([
    [LiveSessionState.CONNECTING, LiveStatusCode.CONNECTING],
    [LiveSessionState.PAUSED, LiveStatusCode.PAUSED],
    [LiveSessionState.CREDITS_REQUIRED, LiveStatusCode.CREDITS_REQUIRED],
    [LiveSessionState.GRACE, LiveStatusCode.GRACE],
    [LiveSessionState.EXHAUSTED, LiveStatusCode.EXHAUSTED],
    [LiveSessionState.UNSUPPORTED, LiveStatusCode.UNSUPPORTED],
    [LiveSessionState.DETACHED, LiveStatusCode.COMPLETED],
  ]);
  return byState.get(state) ?? LiveStatusCode.CONNECTING;
}
