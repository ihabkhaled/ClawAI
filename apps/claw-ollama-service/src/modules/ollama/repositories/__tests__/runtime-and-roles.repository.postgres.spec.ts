import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalModelRole, RuntimeType } from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { RoleAssignmentsRepository } from '../role-assignments.repository';
import { RuntimeConfigsRepository } from '../runtime-configs.repository';

describe.skipIf(!specDatabaseUrl)('Runtime config and role repositories on PostgreSQL', () => {
  let configs: RuntimeConfigsRepository;
  let roles: RoleAssignmentsRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    configs = new RuntimeConfigsRepository(prisma);
    roles = new RoleAssignmentsRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('keeps one config per runtime and upserts it', async () => {
    const runtime = RuntimeType.OLLAMA;
    const created = await configs.create({ runtime, baseUrl: 'http://one.test', isEnabled: false });

    const upserted = await configs.upsertByRuntime({ runtime, baseUrl: 'http://two.test' });

    expect(upserted).toMatchObject({ id: created.id, isEnabled: false });
    expect((await configs.findByRuntime(runtime))?.baseUrl).toBe('http://two.test');
    await expect(configs.create({ runtime, baseUrl: 'http://x.test' })).rejects.toThrow(
      /duplicate|unique/i,
    );
    const other = await configs.upsertByRuntime({
      runtime: RuntimeType.VLLM,
      baseUrl: 'http://v.test',
    });
    expect((await configs.findAll()).map((row) => row.id)).toEqual(
      expect.arrayContaining([created.id, other.id]),
    );
    expect((await configs.update(other.id, { isEnabled: false })).isEnabled).toBe(false);
    expect((await configs.delete(other.id)).id).toBe(other.id);
    await expect(configs.delete(other.id)).rejects.toThrow('RuntimeConfig');
    await expect(configs.update(other.id, {})).rejects.toThrow('RuntimeConfig');
  });

  it('serves the active model of a role until it is deactivated', async () => {
    const model = await prisma.orm.public.LocalModel.create({
      name: randomUUID(),
      tag: 'latest',
      runtime: RuntimeType.OLLAMA,
    });
    const role = LocalModelRole.LOCAL_THINKING;
    const assignment = await roles.create({ modelId: model.id, role });

    expect(await roles.findActiveByRole(role)).toMatchObject({
      id: assignment.id,
      model: { name: model.name },
    });
    await roles.deactivateByRole(role);
    expect(await roles.findActiveByRole(role)).toBeNull();
    expect(await roles.findByModelId(model.id)).toMatchObject([{ isActive: false }]);
    expect((await roles.delete(assignment.id)).id).toBe(assignment.id);
    await expect(roles.delete(assignment.id)).rejects.toThrow('LocalModelRoleAssignment');
  });
});
