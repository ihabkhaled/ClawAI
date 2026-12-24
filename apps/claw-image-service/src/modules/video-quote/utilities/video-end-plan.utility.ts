import { VideoEndAction, VideoEndReason, VideoRefundKind } from '../video-quote.enums';
import type { EndedStep, VideoEndInput, VideoEndPlan } from '../video-quote.types';

function total(steps: readonly EndedStep[], pick: (step: EndedStep) => number): number {
  return steps.reduce((sumSoFar, step) => sumSoFar + pick(step), 0);
}

export function planVideoEnd(input: VideoEndInput): VideoEndPlan {
  const settled = input.steps.filter((step) => step.state === 'SETTLED');
  const open = input.steps.filter((step) => step.state !== 'SETTLED');
  const inFlight = input.steps.filter((step) => step.state === 'IN_FLIGHT');
  const settledMicro = total(settled, (step) => step.chargedMicro);
  const base: VideoEndPlan = {
    action: VideoEndAction.CLOSE,
    releaseStepIds: open.map((step) => step.stepId),
    refundStepIds: [],
    refundMicro: 0,
    keepChargedMicro: settledMicro,
    platformCostMicro: total(inFlight, (step) => step.vendorMicro),
    refundKind: null,
    restoreDailyPlace: false,
  };
  if (input.reason !== VideoEndReason.OUR_FAULT || input.videoDelivered) {
    return base;
  }
  if (input.keptShotsReadyToAssemble && !input.assembleAlreadyRetried) {
    return {
      ...base,
      action: VideoEndAction.RETRY_ASSEMBLE,
      releaseStepIds: [],
      platformCostMicro: 0,
    };
  }
  return {
    ...base,
    refundStepIds: settled.map((step) => step.stepId),
    refundMicro: settledMicro,
    keepChargedMicro: 0,
    platformCostMicro: total([...settled, ...inFlight], (step) => step.vendorMicro),
    refundKind: VideoRefundKind.NO_VIDEO,
    restoreDailyPlace: true,
  };
}
