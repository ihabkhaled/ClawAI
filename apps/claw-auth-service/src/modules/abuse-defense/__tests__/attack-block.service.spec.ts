import { type Mock, vi } from 'vitest';
import { Logger } from '@nestjs/common';

import { UserRole } from '../../../common/enums';
import { type UsersRepository } from '../../users/repositories/users.repository';
import { type AbuseSuspensionRepository } from '../repositories/abuse-suspension.repository';
import { type AttackSourceRepository } from '../repositories/attack-source.repository';
import { type AbuseAuditService } from '../services/abuse-audit.service';
import { type AbuseSuspensionService } from '../services/abuse-suspension.service';
import { AttackBlockService } from '../services/attack-block.service';
import { type BannedDeviceService } from '../services/banned-device.service';

const NOW = new Date('2026-12-28T10:00:00.000Z');
const ENDS = new Date('2027-01-04T10:00:00.000Z');
const REQUEST = { ip: '203.0.113.7', attackKind: 'SQL_INJECTION', blockDays: 7, lookbackDays: 30 };

describe('AttackBlockService', () => {
  let findUserIdsByIp: Mock;
  let findById: Mock;
  let apply: Mock;
  let closeAccess: Mock;
  let markForAttack: Mock;
  let liftAttackBan: Mock;
  let hasLiveAttackBan: Mock;
  let liftAttackMarks: Mock;
  let suspensionLifted: Mock;
  let publishUpdated: Mock;
  let service: AttackBlockService;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    findUserIdsByIp = vi.fn().mockResolvedValue(['u1']);
    findById = vi.fn().mockResolvedValue({ role: UserRole.USER, isSuperAdmin: false });
    apply = vi.fn().mockResolvedValue({ id: 's1' });
    closeAccess = vi.fn().mockResolvedValue(undefined);
    markForAttack = vi.fn().mockResolvedValue(2);
    liftAttackBan = vi.fn().mockResolvedValue(true);
    hasLiveAttackBan = vi.fn().mockResolvedValue(false);
    liftAttackMarks = vi.fn().mockResolvedValue(2);
    suspensionLifted = vi.fn();
    publishUpdated = vi.fn().mockResolvedValue(undefined);
    service = new AttackBlockService(
      { findUserIdsByIp } as unknown as AttackSourceRepository,
      { findById } as unknown as UsersRepository,
      { apply, liftAttackBan, hasLiveAttackBan } as unknown as AbuseSuspensionRepository,
      { closeAccess, publishUpdated } as unknown as AbuseSuspensionService,
      { markForAttack, liftAttackMarks } as unknown as BannedDeviceService,
      { suspended: vi.fn(), suspensionLifted } as unknown as AbuseAuditService,
    );
  });

  it('bans, signs out and marks the devices of an account seen on the address', async () => {
    const result = await service.blockByIp(REQUEST, NOW);

    expect(result).toEqual({ blockedUserIds: ['u1'], accountIds: ['u1'], markedDevices: 2 });
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', endsAt: ENDS }));
    expect(closeAccess).toHaveBeenCalledWith('u1', NOW);
    expect(markForAttack).toHaveBeenCalledWith('u1', ENDS);
  });

  it.each([
    { role: UserRole.ADMIN, isSuperAdmin: false },
    { role: UserRole.USER, isSuperAdmin: true },
  ])('never touches an administrator', async (admin) => {
    findById.mockResolvedValue(admin);

    const result = await service.blockByIp(REQUEST, NOW);

    expect(result).toEqual({ blockedUserIds: [], accountIds: [], markedDevices: 0 });
    expect(apply).not.toHaveBeenCalled();
    expect(markForAttack).not.toHaveBeenCalled();
  });

  it('still marks the devices of an account that is already banned', async () => {
    apply.mockResolvedValue(null);

    const result = await service.blockByIp(REQUEST, NOW);

    expect(result).toEqual({ blockedUserIds: [], accountIds: ['u1'], markedDevices: 2 });
    expect(closeAccess).not.toHaveBeenCalled();
  });

  it('goes on to the next account when one fails', async () => {
    findUserIdsByIp.mockResolvedValue(['u1', 'u2']);
    apply.mockRejectedValueOnce(new Error('database down'));

    const result = await service.blockByIp(REQUEST, NOW);

    expect(result.blockedUserIds).toEqual(['u2']);
    // The failed one may be half blocked, so an unblock must still reach it.
    expect(result.accountIds).toEqual(['u1', 'u2']);
  });

  describe('undoing a block', () => {
    const UNBLOCK = {
      ip: '203.0.113.7',
      blockedAt: NOW.toISOString(),
      actorUserId: 'admin-1',
      accountIds: ['u1'],
    };

    it('frees the accounts and the devices the block caught', async () => {
      await expect(service.unblock(UNBLOCK, NOW)).resolves.toEqual({
        unblockedUserIds: ['u1'],
        liftedDevices: 2,
      });
      const [ban, actor] = liftAttackBan.mock.calls[0] ?? [];
      expect(ban.userId).toBe('u1');
      expect(ban.startedFrom.getTime()).toBeLessThan(NOW.getTime());
      expect(ban.startedTo.getTime()).toBeGreaterThan(NOW.getTime());
      expect(actor).toBe('admin-1');
      expect(suspensionLifted).toHaveBeenCalledWith({
        userId: 'u1',
        actorUserId: 'admin-1',
        lifted: 1,
      });
      expect(publishUpdated).toHaveBeenCalledWith('u1');
      expect(findUserIdsByIp).not.toHaveBeenCalled();
    });

    it('leaves an account another attack block still holds', async () => {
      liftAttackBan.mockResolvedValue(false);
      hasLiveAttackBan.mockResolvedValue(true);
      await expect(service.unblock(UNBLOCK, NOW)).resolves.toEqual({
        unblockedUserIds: [],
        liftedDevices: 0,
      });
      expect(liftAttackMarks).not.toHaveBeenCalled();
    });

    it('frees the devices of an account that was already banned for something else', async () => {
      liftAttackBan.mockResolvedValue(false);
      await expect(service.unblock(UNBLOCK, NOW)).resolves.toEqual({
        unblockedUserIds: [],
        liftedDevices: 2,
      });
      expect(publishUpdated).not.toHaveBeenCalled();
    });

    it('finds the accounts by address for a block recorded before the list existed', async () => {
      const { accountIds: _none, ...legacy } = UNBLOCK;
      const result = await service.unblock(legacy, NOW);
      expect(findUserIdsByIp).toHaveBeenCalledWith('203.0.113.7', expect.any(Date));
      expect(result.unblockedUserIds).toEqual(['u1']);
    });

    it('throws when a write fails, so the administrator can try again', async () => {
      liftAttackMarks.mockRejectedValue(new Error('database down'));
      await expect(service.unblock(UNBLOCK, NOW)).rejects.toThrow('database down');
    });
  });
});
