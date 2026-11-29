import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { seededPolicy } from '../../jobs/__tests__/fixtures/highlight-world.fixture';
import { HighlightPolicyAdminService } from '../services/highlight-policy-admin.service';
import { HighlightPolicyService } from '../services/highlight-policy.service';

function row(version: number, config: unknown = seededPolicy()) {
  return { version, config, note: null, createdBy: null, createdAt: new Date('2026-11-29') };
}

function build(active: ReturnType<typeof row> | null = row(1)) {
  const repository = {
    findActive: vi.fn().mockResolvedValue(active),
    findVersion: vi.fn().mockResolvedValue(active),
    createAndActivate: vi.fn(async (input: { config: unknown }) => row(2, input.config)),
  };
  const policy = new HighlightPolicyService(repository as never);
  const admin = new HighlightPolicyAdminService(repository as never, policy);
  return { repository, policy, admin };
}

describe('HighlightPolicyService', () => {
  it('fails closed on a missing and on an invalid row', async () => {
    await expect(build(null).policy.active()).rejects.toThrow('HIGHLIGHT_POLICY_UNAVAILABLE');
    await expect(build(row(1, { featureEnabled: true })).policy.active()).rejects.toThrow(
      'HIGHLIGHT_POLICY_INVALID',
    );
  });

  it('caches the active version until it is invalidated, and pinned versions for good', async () => {
    const { policy, repository } = build();
    await policy.active();
    await policy.active();
    expect(repository.findActive).toHaveBeenCalledTimes(1);
    policy.invalidate();
    await policy.active();
    expect(repository.findActive).toHaveBeenCalledTimes(2);
    await policy.byVersion(1);
    await policy.byVersion(1);
    expect(repository.findVersion).toHaveBeenCalledTimes(1);
  });

  it.each([null, 'nope', 'constructor', 'toString', '__proto__'])(
    'gives the disabled default plan to the slug %s',
    (slug) => {
      const { policy } = build();
      expect(policy.planPolicy(seededPolicy(), slug).enabled).toBe(false);
    },
  );
});

describe('HighlightPolicyAdminService', () => {
  it('writes a new version from the one the editor started from', async () => {
    const { admin, repository } = build();
    const view = await admin.update({
      adminId: 'admin1',
      baseVersion: 1,
      config: seededPolicy({ killSwitch: true }),
      note: 'stop',
    });
    expect(view.config.killSwitch).toBe(true);
    expect(repository.createAndActivate).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: 'admin1', expectedActiveVersion: 1 }),
    );
  });

  it('refuses a stale base version', async () => {
    const { admin, repository } = build();
    repository.createAndActivate.mockResolvedValue(null as never);
    await expect(
      admin.update({ adminId: 'a', baseVersion: 1, config: seededPolicy(), note: null }),
    ).rejects.toThrow('HIGHLIGHT_POLICY_CHANGED');
  });

  it('names the failing fields of an invalid config and writes nothing', async () => {
    const { admin, repository } = build();
    const failure = await admin
      .update({ adminId: 'a', baseVersion: 1, config: { killSwitch: 1 }, note: null })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(BadRequestException);
    expect((failure as BadRequestException).getResponse()).toMatchObject({
      errorCode: 'HIGHLIGHT_POLICY_INVALID',
    });
    expect(repository.createAndActivate).not.toHaveBeenCalled();
  });

  it('rolls back by writing a copy as a new version, and 404s an unknown one', async () => {
    const { admin, repository } = build();
    await admin.rollback({ adminId: 'a', version: 1 });
    expect(repository.createAndActivate).toHaveBeenCalledWith(
      expect.objectContaining({ note: 'Rollback to version 1', expectedActiveVersion: null }),
    );
    repository.findVersion.mockResolvedValue(null);
    await expect(admin.rollback({ adminId: 'a', version: 9 })).rejects.toThrow(
      'HIGHLIGHT_NOT_FOUND',
    );
  });

  it('shows the active version, and says so when there is none', async () => {
    await expect(build().admin.current()).resolves.toMatchObject({ version: 1 });
    await expect(build(null).admin.current()).rejects.toThrow('HIGHLIGHT_POLICY_UNAVAILABLE');
  });
});
