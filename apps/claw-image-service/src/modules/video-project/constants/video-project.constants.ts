import {
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';

// invariant(order): the job always runs these steps in this order; a step never runs before the one above it.
export const VIDEO_PROJECT_STEP_ORDER: readonly VideoProjectStep[] = [
  VideoProjectStep.STORYBOARD,
  VideoProjectStep.SHOTS,
  VideoProjectStep.VOICE,
  VideoProjectStep.MUSIC,
  VideoProjectStep.ASSEMBLE,
  VideoProjectStep.CHECK,
  VideoProjectStep.DELIVER,
];

// invariant(structure): which shot rows belong to which step; steps not listed have no shot rows.
export const VIDEO_PROJECT_STEP_SHOT_KINDS: Readonly<
  Partial<Record<VideoProjectStep, readonly VideoShotKind[]>>
> = {
  [VideoProjectStep.SHOTS]: [VideoShotKind.FILMED, VideoShotKind.DRAWN, VideoShotKind.PICTURE],
  [VideoProjectStep.VOICE]: [VideoShotKind.VOICE],
  [VideoProjectStep.MUSIC]: [VideoShotKind.MUSIC],
};

// invariant(state-machine): a project that is any of these may still be leased and written by a worker.
export const VIDEO_PROJECT_LEASABLE_STATUSES: readonly VideoProjectStatus[] = [
  VideoProjectStatus.QUEUED,
  VideoProjectStatus.RUNNING,
];

// invariant(state-machine): nothing leaves a terminal project state.
export const VIDEO_PROJECT_TERMINAL_STATUSES: readonly VideoProjectStatus[] = [
  VideoProjectStatus.COMPLETED,
  VideoProjectStatus.FAILED,
  VideoProjectStatus.STOPPED,
];

// invariant(state-machine): the legal project moves; everything else is refused.
export const VIDEO_PROJECT_TRANSITIONS: Readonly<
  Record<VideoProjectStatus, readonly VideoProjectStatus[]>
> = {
  [VideoProjectStatus.DRAFT]: [VideoProjectStatus.QUEUED, VideoProjectStatus.STOPPED],
  [VideoProjectStatus.QUEUED]: [
    VideoProjectStatus.RUNNING,
    VideoProjectStatus.STOPPED,
    VideoProjectStatus.FAILED,
  ],
  [VideoProjectStatus.RUNNING]: [
    VideoProjectStatus.COMPLETED,
    VideoProjectStatus.FAILED,
    VideoProjectStatus.STOPPED,
  ],
  [VideoProjectStatus.COMPLETED]: [],
  [VideoProjectStatus.FAILED]: [],
  [VideoProjectStatus.STOPPED]: [],
};

// invariant(state-machine): the legal shot moves. FAILED goes back to PENDING only as a counted remake.
export const VIDEO_SHOT_TRANSITIONS: Readonly<Record<VideoShotStatus, readonly VideoShotStatus[]>> =
  {
    [VideoShotStatus.PENDING]: [VideoShotStatus.HELD, VideoShotStatus.SKIPPED],
    [VideoShotStatus.HELD]: [
      VideoShotStatus.RUNNING,
      VideoShotStatus.FAILED,
      VideoShotStatus.SKIPPED,
    ],
    [VideoShotStatus.RUNNING]: [VideoShotStatus.STORED, VideoShotStatus.FAILED],
    // FAILED from STORED: the judge sent a kept clip back (the hold is released, the platform repeats it).
    [VideoShotStatus.STORED]: [VideoShotStatus.SETTLED, VideoShotStatus.FAILED],
    [VideoShotStatus.SETTLED]: [],
    [VideoShotStatus.FAILED]: [VideoShotStatus.PENDING, VideoShotStatus.SKIPPED],
    [VideoShotStatus.SKIPPED]: [],
  };

// invariant(state-machine): a shot in these states has no more steps of its own.
export const VIDEO_SHOT_DONE_STATUSES: readonly VideoShotStatus[] = [
  VideoShotStatus.SETTLED,
  VideoShotStatus.SKIPPED,
];

// invariant(state-machine): a shot in these states holds bytes the assembler can use.
export const VIDEO_SHOT_KEPT_STATUSES: readonly VideoShotStatus[] = [
  VideoShotStatus.STORED,
  VideoShotStatus.SETTLED,
];

export const VIDEO_PROJECT_ERROR_CODES = {
  VENDOR_STATE_UNKNOWN: 'VENDOR_STATE_UNKNOWN',
  HOLD_EXPIRED: 'HOLD_EXPIRED',
  NO_VIDEO: 'NO_VIDEO',
} as const;

// invariant(wire): refund reason sent to auth-service for our fault with no video (new refund kind, PLAN section 6).
export const VIDEO_REFUND_REASON_NO_VIDEO = 'NO_VIDEO';

// invariant(export): bump when the shape of the user data export changes.
export const VIDEO_PROJECT_EXPORT_VERSION = 1;

// invariant(structure): every read of a project loads its shots in their order.
export const SHOTS_IN_ORDER = { shots: { orderBy: { position: 'asc' as const } } };
