import { VideoProjectStatus } from '../../../../generated/prisma';
import { LeaseRefusal } from '../../enums/video-project.enums';
import {
  claimLease,
  holdsLease,
  isLeaseLive,
  leaseExpiry,
  needsWorker,
} from '../video-project-lease.utility';
import { minutesFromNow, NOW, project } from './video-project.fixtures';

describe('lease', () => {
  it('is granted when nobody holds it', () => {
    expect(claimLease(project(), 'w1', NOW, 60)).toEqual({
      ok: true,
      expiresAt: new Date(NOW.getTime() + 60_000),
      takenOver: false,
    });
  });

  it('is refused while another worker holds a live lease', () => {
    const held = project({ leaseOwner: 'w1', leaseExpiresAt: minutesFromNow(1) });
    expect(claimLease(held, 'w2', NOW, 60)).toEqual({
      ok: false,
      reason: LeaseRefusal.HELD_BY_OTHER,
    });
  });

  it('is taken over once the old lease ran out, and says so', () => {
    const dead = project({ leaseOwner: 'w1', leaseExpiresAt: minutesFromNow(-1) });
    const claim = claimLease(dead, 'w2', NOW, 60);
    expect(claim.ok && claim.takenOver).toBe(true);
  });

  it('lets the holder claim again without counting a takeover', () => {
    const mine = project({ leaseOwner: 'w1', leaseExpiresAt: minutesFromNow(1) });
    const claim = claimLease(mine, 'w1', NOW, 60);
    expect(claim.ok && claim.takenOver).toBe(false);
  });

  it('is refused for a draft or a finished project', () => {
    for (const status of [
      VideoProjectStatus.DRAFT,
      VideoProjectStatus.COMPLETED,
      VideoProjectStatus.FAILED,
      VideoProjectStatus.STOPPED,
    ]) {
      expect(claimLease(project({ status }), 'w1', NOW, 60)).toEqual({
        ok: false,
        reason: LeaseRefusal.NOT_LEASABLE,
      });
    }
  });

  it('treats the exact expiry moment as expired', () => {
    const edge = project({ leaseOwner: 'w1', leaseExpiresAt: NOW });
    expect(isLeaseLive(edge, NOW)).toBe(false);
    expect(holdsLease(edge, 'w1', NOW)).toBe(false);
  });

  it('shows which projects need a worker after a restart', () => {
    expect(needsWorker(project({ status: VideoProjectStatus.QUEUED }), NOW)).toBe(true);
    expect(
      needsWorker(project({ leaseOwner: 'w1', leaseExpiresAt: minutesFromNow(-1) }), NOW),
    ).toBe(true);
    expect(needsWorker(project({ leaseOwner: 'w1', leaseExpiresAt: minutesFromNow(1) }), NOW)).toBe(
      false,
    );
    expect(needsWorker(project({ status: VideoProjectStatus.STOPPED }), NOW)).toBe(false);
  });

  it('refuses a lease length that is not a positive whole number of seconds', () => {
    expect(() => leaseExpiry(NOW, 0)).toThrow(RangeError);
    expect(() => leaseExpiry(NOW, 1.5)).toThrow(RangeError);
  });
});
