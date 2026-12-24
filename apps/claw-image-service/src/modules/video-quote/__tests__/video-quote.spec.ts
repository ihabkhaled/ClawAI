import {
  type EndedStep,
  needsStartPress,
  planVideoEnd,
  VideoEndAction,
  VideoEndReason,
  VideoRefundKind,
  VideoStepKind,
} from '../index';

// The price of a video comes only from auth-service (PaygMeter.quoteMedia, margin included there). This module
// holds no price list and no margin: it only decides when Start is needed and how a video ends.
describe('needsStartPress', () => {
  it('asks for Start only above the set amount', () => {
    expect(needsStartPress(1_000_000, 100)).toBe(false);
    expect(needsStartPress(1_000_001, 100)).toBe(true);
    expect(needsStartPress(1, 0)).toBe(true);
  });
});

describe('planVideoEnd', () => {
  const steps: EndedStep[] = [
    {
      stepId: 'voice',
      kind: VideoStepKind.VOICE,
      state: 'SETTLED',
      chargedMicro: 20_000,
      heldMicro: 0,
      vendorMicro: 20_000,
    },
    {
      stepId: 'shot1',
      kind: VideoStepKind.SHOT,
      state: 'SETTLED',
      chargedMicro: 960_000,
      heldMicro: 0,
      vendorMicro: 800_000,
    },
    {
      stepId: 'shot2',
      kind: VideoStepKind.SHOT,
      state: 'IN_FLIGHT',
      chargedMicro: 0,
      heldMicro: 960_000,
      vendorMicro: 800_000,
    },
    {
      stepId: 'shot3',
      kind: VideoStepKind.SHOT,
      state: 'HELD',
      chargedMicro: 0,
      heldMicro: 960_000,
      vendorMicro: 0,
    },
  ];
  const base = {
    steps,
    videoDelivered: false,
    keptShotsReadyToAssemble: false,
    assembleAlreadyRetried: false,
  };

  it('retries the assembly from kept shots before refunding', () => {
    const plan = planVideoEnd({
      ...base,
      reason: VideoEndReason.OUR_FAULT,
      keptShotsReadyToAssemble: true,
    });
    expect(plan.action).toBe(VideoEndAction.RETRY_ASSEMBLE);
    expect(plan.refundMicro).toBe(0);
    expect(plan.releaseStepIds).toEqual([]);
  });

  it('refunds everything on our fault with no video, and books the vendor bill as platform cost', () => {
    const plan = planVideoEnd({
      ...base,
      reason: VideoEndReason.OUR_FAULT,
      keptShotsReadyToAssemble: true,
      assembleAlreadyRetried: true,
    });
    expect(plan.refundKind).toBe(VideoRefundKind.NO_VIDEO);
    expect(plan.refundMicro).toBe(980_000);
    expect(plan.refundStepIds).toEqual(['voice', 'shot1']);
    expect(plan.releaseStepIds).toEqual(['shot2', 'shot3']);
    expect(plan.keepChargedMicro).toBe(0);
    expect(plan.platformCostMicro).toBe(1_620_000);
    expect(plan.restoreDailyPlace).toBe(true);
  });

  it('refunds nothing when the video was delivered', () => {
    const plan = planVideoEnd({ ...base, reason: VideoEndReason.OUR_FAULT, videoDelivered: true });
    expect(plan.refundMicro).toBe(0);
    expect(plan.refundKind).toBeNull();
    expect(plan.keepChargedMicro).toBe(980_000);
  });

  it('on Stop releases open holds, keeps settled charges, books the in-flight shot as platform cost', () => {
    const plan = planVideoEnd({ ...base, reason: VideoEndReason.USER_STOP });
    expect(plan.releaseStepIds).toEqual(['shot2', 'shot3']);
    expect(plan.keepChargedMicro).toBe(980_000);
    expect(plan.refundMicro).toBe(0);
    expect(plan.platformCostMicro).toBe(800_000);
    expect(plan.restoreDailyPlace).toBe(false);
  });

  it('on a vendor refusal releases open holds and keeps settled charges', () => {
    const plan = planVideoEnd({ ...base, reason: VideoEndReason.VENDOR_REFUSED });
    expect(plan.releaseStepIds).toEqual(['shot2', 'shot3']);
    expect(plan.refundKind).toBeNull();
    expect(plan.keepChargedMicro).toBe(980_000);
  });
});
