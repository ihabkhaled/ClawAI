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
  let service: AttackBlockService;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    findUserIdsByIp = vi.fn().mockResolvedValue(['u1']);
    findById = vi.fn().mockResolvedValue({ role: UserRole.USER, isSuperAdmin: false });
    apply = vi.fn().mockResolvedValue({ id: 's1' });
    closeAccess = vi.fn().mockResolvedValue(undefined);
    markForAttack = vi.fn().mockResolvedValue(2);
    service = new AttackBlockService(
      { findUserIdsByIp } as unknown as AttackSourceRepository,
      { findById } as unknown as UsersRepository,
      { apply } as unknown as AbuseSuspensionRepository,
      { closeAccess, publishUpdated: vi.fn() } as unknown as AbuseSuspensionService,
      { markForAttack } as unknown as BannedDeviceService,
      { suspended: vi.fn() } as unknown as AbuseAuditService,
    );
  });

  it('bans, signs out and marks the devices of an account seen on the address', async () => {
    const result = await service.blockByIp(REQUEST, NOW);

    expect(result).toEqual({ blockedUserIds: ['u1'], markedDevices: 2 });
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

    expect(result).toEqual({ blockedUserIds: [], markedDevices: 0 });
    expect(apply).not.toHaveBeenCalled();
    expect(markForAttack).not.toHaveBeenCalled();
  });

  it('still marks the devices of an account that is already banned', async () => {
    apply.mockResolvedValue(null);

    const result = await service.blockByIp(REQUEST, NOW);

    expect(result).toEqual({ blockedUserIds: [], markedDevices: 2 });
    expect(closeAccess).not.toHaveBeenCalled();
  });

  it('goes on to the next account when one fails', async () => {
    findUserIdsByIp.mockResolvedValue(['u1', 'u2']);
    apply.mockRejectedValueOnce(new Error('database down'));

    const result = await service.blockByIp(REQUEST, NOW);

    expect(result.blockedUserIds).toEqual(['u2']);
  });
});
