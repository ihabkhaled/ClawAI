import { VideoProjectStatus } from '../../../generated/prisma';
import { VIDEO_PROJECT_LEASABLE_STATUSES } from '../constants/video-project.constants';
import { LeaseRefusal } from '../enums/video-project.enums';
import type { LeaseClaim, LeaseFields } from '../types/video-project.types';

function assertTtl(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError('lease ttl must be a positive whole number of seconds');
  }
}

export function leaseExpiry(now: Date, ttlSeconds: number): Date {
  assertTtl(ttlSeconds);
  return new Date(now.getTime() + ttlSeconds * 1000);
}

export function isLeaseLive(project: LeaseFields, now: Date): boolean {
  return (
    project.leaseOwner !== null &&
    project.leaseExpiresAt !== null &&
    project.leaseExpiresAt.getTime() > now.getTime()
  );
}

export function holdsLease(project: LeaseFields, owner: string, now: Date): boolean {
  return isLeaseLive(project, now) && project.leaseOwner === owner;
}

export function claimLease(
  project: LeaseFields,
  owner: string,
  now: Date,
  ttlSeconds: number,
): LeaseClaim {
  if (!VIDEO_PROJECT_LEASABLE_STATUSES.includes(project.status)) {
    return { ok: false, reason: LeaseRefusal.NOT_LEASABLE };
  }
  if (isLeaseLive(project, now) && project.leaseOwner !== owner) {
    return { ok: false, reason: LeaseRefusal.HELD_BY_OTHER };
  }
  return {
    ok: true,
    expiresAt: leaseExpiry(now, ttlSeconds),
    takenOver: project.leaseOwner !== null && project.leaseOwner !== owner,
  };
}

export function needsWorker(project: LeaseFields, now: Date): boolean {
  return (
    (project.status === VideoProjectStatus.QUEUED ||
      project.status === VideoProjectStatus.RUNNING) &&
    !isLeaseLive(project, now)
  );
}
