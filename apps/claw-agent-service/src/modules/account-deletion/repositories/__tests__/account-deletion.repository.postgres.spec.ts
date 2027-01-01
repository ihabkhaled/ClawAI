import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
import { AccountDeletionRepository } from '../account-deletion.repository';

describe.skipIf(!specDatabaseUrl)('AccountDeletionRepository on PostgreSQL', () => {
  let repository: AccountDeletionRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new AccountDeletionRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  /** One row of everything an account can own. */
  const account = async (userId: string, listingId: string) => {
    const { orm } = prisma;
    const rows = agentRows(prisma);
    const device = await rows.device(userId);
    const session = await rows.session(userId, { deviceId: device.id });
    const command = await rows.command(userId, session.id);
    await orm.public.RefreshToken.create({
      deviceId: device.id,
      tokenHash: randomUUID(),
      jti: randomUUID(),
      expiresAt: at(DAY_MS),
    });
    const routine = { userId, name: 'n', command: 'c', intervalMinutes: 5, nextRunAt: at(DAY_MS) };
    for (const deviceId of [device.id, null]) {
      const saved = await orm.public.ScheduledCommand.create({ ...routine, deviceId });
      await orm.public.RoutineSecret.create({
        userId,
        routineId: saved.id,
        name: 'TOKEN',
        ciphertext: 'x',
      });
    }
    await orm.public.LocalRepo.create({
      userId,
      sessionId: session.id,
      name: 'r',
      repoPath: '/r',
    });
    await orm.public.FileWatchEvent.create({
      userId,
      sessionId: session.id,
      eventType: 'CREATED',
      filePath: '/f',
    });
    await orm.public.RunnerCredential.create({
      userId,
      sessionId: session.id,
      tokenHash: randomUUID(),
      tokenPrefix: 'p',
    });
    const approved = { approvedByUserId: userId, deviceHint: {}, expiresAt: at(DAY_MS) };
    await orm.public.PairingRequest.create({
      ...approved,
      codeHash: randomUUID(),
      stateNonce: 'n',
    });
    await orm.public.DeviceCodeRequest.create({
      ...approved,
      userCode: randomUUID(),
      deviceCodeHash: randomUUID(),
    });
    const invocation = {
      deviceId: device.id,
      capabilityClass: 'SCREEN' as const,
      capabilityOperation: 'SCREENSHOT' as const,
      targetDescriptor: {},
      requiredScopes: [],
      blastRadius: 'NONE' as const,
      reversibility: 'REVERSIBLE' as const,
      payload: {},
      expiresAt: at(DAY_MS),
    };
    await orm.public.CapabilityInvocation.create({ ...invocation, userId });
    const reviewed = await orm.public.CapabilityInvocation.create({
      ...invocation,
      userId: randomUUID(),
      reviewedBy: userId,
    });
    const recipe = await orm.public.Recipe.create({ userId, name: 'r', dsl: {} });
    const run = await orm.public.RecipeRun.create({
      userId,
      recipeId: recipe.id,
      deviceId: device.id,
      params: {},
    });
    await orm.public.RecipeRunStep.create({ recipeRunId: run.id, stepId: 's', stepIndex: 0 });
    await orm.public.ActivityMemoryEntry.create({
      userId,
      deviceId: device.id,
      kind: 'k',
      summary: 's',
      occurredAt: at(0),
    });
    await orm.public.AgentSuggestion.create({
      userId,
      kind: 'k',
      summary: 's',
      occurrencesLast7d: 1,
      sourceActivityIds: [],
    });
    await orm.public.MarketplaceListing.create({
      publisherUserId: userId,
      name: 'own',
      dsl: {},
      signaturePublicKey: 'k',
      signature: 's',
    });
    await orm.public.MarketplaceInstall.create({ userId, listingId });
    return { device, command, reviewed };
  };

  it('removes all a user owns in two steps and leaves another account alone', async () => {
    const userId = randomUUID();
    const other = randomUUID();
    const listing = await prisma.orm.public.MarketplaceListing.create({
      publisherUserId: randomUUID(),
      name: 'shared',
      dsl: {},
      signaturePublicKey: 'k',
      signature: 's',
      installs: 2,
    });
    const mine = await account(userId, listing.id);
    const theirs = await account(other, listing.id);

    const commandIds = await repository.takeCommandIds(userId);
    expect(commandIds).toEqual([mine.command.id]);
    expect(await repository.deleteCommands(userId, [...commandIds, theirs.command.id])).toBe(1);
    const deviceIds = await repository.takeDeviceIds(userId);
    expect(deviceIds).toEqual([mine.device.id]);
    expect(await repository.deleteDevices(userId, [...deviceIds])).toEqual({
      devices: 1,
      refreshTokens: 1,
      routines: 1,
      routineSecrets: 1,
    });

    const counts = await repository.deleteRemaining(userId);
    expect(counts).toEqual({
      routines: 1,
      routineSecrets: 1,
      sessions: 1,
      repos: 1,
      fileEvents: 1,
      runnerCredentials: 1,
      pairingRequests: 1,
      deviceCodeRequests: 1,
      invocations: 1,
      reviewStamps: 1,
      recipeSteps: 1,
      recipeRuns: 1,
      recipes: 1,
      activityEntries: 1,
      suggestions: 1,
      listings: 1,
      installs: 1,
    });
    const { orm } = prisma;
    const reviewed = await orm.public.CapabilityInvocation.where({ id: mine.reviewed.id }).first();
    expect(reviewed?.reviewedBy).toBeNull();
    const shared = await orm.public.MarketplaceListing.where({ id: listing.id }).first();
    expect(shared?.installs).toBe(1);
    expect(await repository.takeDeviceIds(other)).toEqual([theirs.device.id]);
    expect(await repository.takeCommandIds(other)).toEqual([theirs.command.id]);
    expect(Object.values(await repository.deleteRemaining(userId)).every((n) => n === 0)).toBe(
      true,
    );
  });
});
