import { VideoShotKind, VideoShotStatus } from '../../../../generated/prisma';
import { ShotAction } from '../../enums/video-project.enums';
import { actionForShot, planResume } from '../video-project-resume.utility';
import { minutesFromNow, NOW, project, shot } from './video-project.fixtures';

const act = (overrides: Parameters<typeof shot>[0], stopping = false, max = 1) =>
  actionForShot(shot(overrides), NOW, max, stopping);

describe('restart in every step of a shot', () => {
  it('starts a pending shot with its hold', () => {
    expect(act({ status: VideoShotStatus.PENDING })).toBe(ShotAction.TAKE_HOLD);
  });

  it('calls the vendor for a held shot whose call was not made', () => {
    expect(act({ status: VideoShotStatus.HELD, holdReservationId: 'r1' })).toBe(
      ShotAction.CALL_VENDOR,
    );
  });

  it('polls a running shot that has an operation and never calls the vendor again', () => {
    const action = act({
      status: VideoShotStatus.RUNNING,
      vendorCalledAt: NOW,
      providerOperationId: 'op-1',
    });
    expect(action).toBe(ShotAction.POLL_VENDOR);
  });

  it('does not buy twice when a call may have been made but no operation was saved', () => {
    expect(act({ status: VideoShotStatus.RUNNING, vendorCalledAt: NOW })).toBe(
      ShotAction.MARK_UNKNOWN_AND_RELEASE,
    );
  });

  it('only calls when the running row never reached the vendor', () => {
    expect(act({ status: VideoShotStatus.RUNNING })).toBe(ShotAction.CALL_VENDOR);
  });

  it('settles a stored shot whose hold is still open', () => {
    expect(
      act({
        status: VideoShotStatus.STORED,
        holdReservationId: 'r1',
        holdExpiresAt: minutesFromNow(5),
      }),
    ).toBe(ShotAction.SETTLE);
  });

  it('reserves again before settling when the hold was swept', () => {
    expect(
      act({
        status: VideoShotStatus.STORED,
        holdReservationId: 'r1',
        holdExpiresAt: minutesFromNow(-1),
      }),
    ).toBe(ShotAction.RESERVE_AGAIN_THEN_SETTLE);
    expect(act({ status: VideoShotStatus.STORED })).toBe(ShotAction.RESERVE_AGAIN_THEN_SETTLE);
  });

  it('does nothing for a settled or skipped shot, so the same step twice buys nothing', () => {
    expect(act({ status: VideoShotStatus.SETTLED })).toBe(ShotAction.NONE);
    expect(act({ status: VideoShotStatus.SKIPPED })).toBe(ShotAction.NONE);
  });

  it('remakes a failed shot once, then draws a filmed one and gives up the rest', () => {
    expect(act({ status: VideoShotStatus.FAILED, remakes: 0 })).toBe(ShotAction.REMAKE);
    expect(act({ status: VideoShotStatus.FAILED, remakes: 1 })).toBe(ShotAction.DRAW_INSTEAD);
    expect(act({ status: VideoShotStatus.FAILED, remakes: 1, kind: VideoShotKind.VOICE })).toBe(
      ShotAction.GIVE_UP,
    );
    expect(act({ status: VideoShotStatus.FAILED, remakes: 0 }, false, 0)).toBe(
      ShotAction.DRAW_INSTEAD,
    );
  });

  it('has nothing to buy for a drawn scene', () => {
    expect(act({ kind: VideoShotKind.DRAWN, status: VideoShotStatus.PENDING })).toBe(
      ShotAction.NONE,
    );
  });
});

describe('Stop in every step of a shot', () => {
  it('skips what was not bought and releases a hold that was taken', () => {
    expect(act({ status: VideoShotStatus.PENDING }, true)).toBe(ShotAction.SKIP);
    expect(act({ status: VideoShotStatus.HELD, holdReservationId: 'r1' }, true)).toBe(
      ShotAction.RELEASE_HOLD_AND_SKIP,
    );
    expect(act({ status: VideoShotStatus.FAILED }, true)).toBe(ShotAction.SKIP);
  });

  it('lets a shot in flight finish, keeps it and settles it, because the vendor bills anyway', () => {
    expect(
      act(
        { status: VideoShotStatus.RUNNING, vendorCalledAt: NOW, providerOperationId: 'op-1' },
        true,
      ),
    ).toBe(ShotAction.WAIT_KEEP_AND_SETTLE);
  });

  it('still marks an in-flight shot unknown when no operation was saved', () => {
    expect(act({ status: VideoShotStatus.RUNNING, vendorCalledAt: NOW }, true)).toBe(
      ShotAction.MARK_UNKNOWN_AND_RELEASE,
    );
  });

  it('settles a stored shot and leaves a settled one alone', () => {
    expect(
      act(
        {
          status: VideoShotStatus.STORED,
          holdReservationId: 'r',
          holdExpiresAt: minutesFromNow(3),
        },
        true,
      ),
    ).toBe(ShotAction.SETTLE);
    expect(act({ status: VideoShotStatus.SETTLED }, true)).toBe(ShotAction.NONE);
  });
});

describe('planResume', () => {
  it('reports the plan for a whole project and whether the step is complete', () => {
    const plan = planResume({
      project: project(),
      shots: [
        shot({ id: 'a', status: VideoShotStatus.SETTLED }),
        shot({ id: 'b', status: VideoShotStatus.PENDING }),
      ],
      now: NOW,
      maxRemakesPerShot: 1,
    });
    expect(plan.stopping).toBe(false);
    expect(plan.stepComplete).toBe(false);
    expect(plan.shotActions).toEqual([
      { shotId: 'a', action: ShotAction.NONE },
      { shotId: 'b', action: ShotAction.TAKE_HOLD },
    ]);
  });

  it('plans a stop when a stop was asked for', () => {
    const plan = planResume({
      project: project({ stopRequestedAt: NOW }),
      shots: [shot({ status: VideoShotStatus.PENDING })],
      now: NOW,
      maxRemakesPerShot: 1,
    });
    expect(plan.stopping).toBe(true);
    expect(plan.shotActions[0]?.action).toBe(ShotAction.SKIP);
  });
});
