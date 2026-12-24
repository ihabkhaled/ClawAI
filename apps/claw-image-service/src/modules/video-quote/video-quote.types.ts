import type {
  VideoEndAction,
  VideoEndReason,
  VideoRefundKind,
  VideoStepKind,
} from './video-quote.enums';

export interface EndedStep {
  stepId: string;
  kind: VideoStepKind;
  state: 'SETTLED' | 'HELD' | 'IN_FLIGHT';
  chargedMicro: number;
  heldMicro: number;
  vendorMicro: number;
}

export interface VideoEndInput {
  reason: VideoEndReason;
  steps: readonly EndedStep[];
  videoDelivered: boolean;
  keptShotsReadyToAssemble: boolean;
  assembleAlreadyRetried: boolean;
}

export interface VideoEndPlan {
  action: VideoEndAction;
  releaseStepIds: readonly string[];
  refundStepIds: readonly string[];
  refundMicro: number;
  keepChargedMicro: number;
  platformCostMicro: number;
  refundKind: VideoRefundKind | null;
  restoreDailyPlace: boolean;
}
