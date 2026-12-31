import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OrganizationRole } from '../../../../generated/prisma';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { OrganizationRepository } from '../organization.repository';

describe.skipIf(!specDatabaseUrl)('OrganizationRepository on PostgreSQL', () => {
  let repository: OrganizationRepository;
  let prisma: PrismaService;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new OrganizationRepository(prisma);
    rows = agentRows(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const found = (userId: string) =>
    repository.createWithOwner({ name: 'org', slug: randomUUID() }, userId);

  it('creates an organization with its owner, and rolls back on a taken slug', async () => {
    const userId = randomUUID();
    const organization = await found(userId);

    expect(await repository.findById(organization.id)).toEqual(organization);
    expect(await repository.findBySlug(organization.slug)).toEqual(organization);
    expect((await repository.findMembershipForUser(organization.id, userId))?.role).toBe(
      OrganizationRole.OWNER,
    );
    const intruder = randomUUID();
    await expect(
      repository.createWithOwner({ name: 'dup', slug: organization.slug }, intruder),
    ).rejects.toThrow();
    expect(await repository.listOrganizationsForUser(intruder)).toEqual([]);
  });

  it('adds members in join order and updates metadata', async () => {
    const owner = randomUUID();
    const member = randomUUID();
    const organization = await repository.create({ name: 'n', slug: randomUUID() });
    await repository.addMember({
      organizationId: organization.id,
      userId: owner,
      createdAt: at(-DAY_MS),
    });
    await repository.addMember({ organizationId: organization.id, userId: member });

    const members = await repository.listMembers(organization.id);
    expect(members.map((row) => row.userId)).toEqual([owner, member]);
    expect((await repository.listOrganizationsForUser(member)).map((o) => o.id)).toEqual([
      organization.id,
    ]);
    expect(
      (await repository.updateMetadata(organization.id, { ssoEnabled: true })).ssoEnabled,
    ).toBe(true);
    await expect(repository.updateMetadata(randomUUID(), { name: 'x' })).rejects.toThrow(
      'Organization',
    );
  });

  it('keeps one policy per organization and lists the policies of a member’s organizations', async () => {
    const userId = randomUUID();
    const first = await found(userId);
    const second = await found(userId);
    const foreign = await found(randomUUID());
    const policy = {
      allowedTools: ['read'],
      maximumRisk: 'R2',
      rules: [{ effect: 'deny' }],
      trust: { domains: ['a.test'] },
      minRunnerVersion: null,
    };

    expect(await repository.findPolicy(first.id)).toBeNull();
    const saved = await repository.upsertPolicy(first.id, policy as never);
    const again = await repository.upsertPolicy(first.id, {
      ...policy,
      maximumRisk: 'R1',
    } as never);
    expect(again.id).toBe(saved.id);
    expect(await repository.findPolicy(first.id)).toMatchObject({
      maximumRisk: 'R1',
      allowedTools: ['read'],
      rules: [{ effect: 'deny' }],
      deniedEffects: [],
    });
    await repository.upsertPolicy(second.id, policy as never);
    await repository.upsertPolicy(foreign.id, policy as never);
    const listed = (await repository.listPoliciesForUser(userId)).map((row) => row.organizationId);
    expect(listed.sort()).toEqual([first.id, second.id].sort());
  });

  it('builds the device matrix of an organization, latest seen first, with pending counts', async () => {
    const userId = randomUUID();
    const organization = await found(userId);
    const never = await rows.device(userId, { name: 'never' });
    const seen = await rows.device(userId, {
      name: 'seen',
      lastSeenAt: new Date('2030-03-03T03:03:03.000Z'),
    });
    await rows.device(randomUUID());
    const invocation = {
      userId,
      deviceId: seen.id,
      capabilityClass: 'SCREEN' as const,
      capabilityOperation: 'SCREENSHOT' as const,
      targetDescriptor: {},
      requiredScopes: [],
      blastRadius: 'NONE' as const,
      reversibility: 'REVERSIBLE' as const,
      payload: {},
      expiresAt: at(DAY_MS),
    };
    await prisma.orm.public.CapabilityInvocation.create(invocation);
    await prisma.orm.public.CapabilityInvocation.create({ ...invocation, status: 'APPROVED' });

    const matrix = await repository.listDevicesForOrganization(organization.id);
    expect(matrix.map((row) => row.deviceId)).toEqual([seen.id, never.id]);
    expect(matrix[0]).toMatchObject({
      deviceName: 'seen',
      userId,
      status: 'ACTIVE',
      pendingCapabilities: 1,
    });
    expect(matrix[0]?.lastSeenAt?.toISOString()).toBe('2030-03-03T03:03:03.000Z');
    expect(matrix[1]).toMatchObject({ lastSeenAt: null, pendingCapabilities: 0 });
  });
});
