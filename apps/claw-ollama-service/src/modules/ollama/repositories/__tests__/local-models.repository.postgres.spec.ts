import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LocalModelRole, ModelCategory, RuntimeType } from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type CreateLocalModelData } from '../../types/ollama.types';
import { LocalModelsRepository } from '../local-models.repository';

describe.skipIf(!specDatabaseUrl)('LocalModelsRepository on PostgreSQL', () => {
  let repository: LocalModelsRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new LocalModelsRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  // LOCAL_AI is this spec's own runtime, so a sweep over a runtime only meets its rows.
  const model = (over: Partial<CreateLocalModelData> = {}): CreateLocalModelData => ({
    name: `local-${randomUUID()}`,
    tag: 'latest',
    runtime: RuntimeType.LOCAL_AI,
    ...over,
  });
  const names = (rows: { name: string }[]): string[] => rows.map((row) => row.name);

  it('stores a model with its size and refuses the same name, tag and runtime twice', async () => {
    const data = model({ sizeBytes: 9_000_000_000n, category: ModelCategory.CODING });

    const created = await repository.create(data);

    expect(await repository.findById(created.id)).toMatchObject({
      sizeBytes: 9_000_000_000n,
      isInstalled: true,
    });
    await expect(repository.create(data)).rejects.toThrow(/duplicate|unique/i);
  });

  it('upserts in place, keeping what the second call left out and reinstalling', async () => {
    const data = model({ family: 'llama', sizeBytes: 5n, isInstalled: false });
    const first = await repository.upsertByNameTagRuntime(data);

    const second = await repository.upsertByNameTagRuntime({
      name: data.name,
      tag: data.tag,
      runtime: data.runtime,
      parameters: '7B',
    });

    expect(second).toMatchObject({
      id: first.id,
      family: 'llama',
      sizeBytes: 5n,
      parameters: '7B',
      isInstalled: true,
    });
  });

  it('pages newest first with roles and counts the same filter', async () => {
    const filters = { runtime: RuntimeType.COMFYUI, isInstalled: true };
    const older = await repository.create(model({ runtime: RuntimeType.COMFYUI }));
    const newer = await repository.create(model({ runtime: RuntimeType.COMFYUI }));
    await repository.create(model({ runtime: RuntimeType.COMFYUI, isInstalled: false }));
    await prisma.orm.public.LocalModelRoleAssignment.create({
      modelId: newer.id,
      role: LocalModelRole.LOCAL_IMAGE_GENERATION,
      isActive: false,
    });

    const [first] = await repository.findAll(filters, 1, 1);
    expect(first).toMatchObject({
      id: newer.id,
      roles: [{ role: LocalModelRole.LOCAL_IMAGE_GENERATION }],
    });
    expect((await repository.findAll(filters, 2, 1))[0]?.id).toBe(older.id);
    expect(await repository.countAll(filters)).toBe(2);
    expect(await repository.countAll({ runtime: RuntimeType.COMFYUI })).toBe(3);
  });

  it('lists installed models by name, with roles where asked', async () => {
    const b = await repository.create(model({ name: `b-${randomUUID()}` }));
    const a = await repository.create(model({ name: `a-${randomUUID()}` }));
    const gone = await repository.create(model({ isInstalled: false }));
    const own = (rows: { name: string }[]): string[] =>
      names(rows).filter((name) => [a.name, b.name, gone.name].includes(name));

    expect(own(await repository.findAllInstalled())).toEqual([a.name, b.name]);
    expect(own(await repository.findAllInstalledWithRoles())).toEqual([a.name, b.name]);
    expect(own(await repository.findByRuntime(RuntimeType.LOCAL_AI)).sort()).toEqual([
      a.name,
      b.name,
    ]);
    const dedup = await repository.findInstalledForDedup();
    expect(dedup).toContainEqual({ name: a.name, tag: 'latest' });
    expect(dedup).not.toContainEqual({ name: gone.name, tag: 'latest' });
  });

  it('marks only the missing models of one runtime as uninstalled', async () => {
    const present = await repository.create(model({ runtime: RuntimeType.VLLM }));
    const missing = await repository.create(model({ runtime: RuntimeType.VLLM }));
    const elsewhere = await repository.create(model());

    const count = await repository.markMissingAsUninstalled(
      [`${present.name}:latest`],
      RuntimeType.VLLM,
    );

    expect(count).toBe(1);
    expect((await repository.findById(missing.id))?.isInstalled).toBe(false);
    expect((await repository.findById(present.id))?.isInstalled).toBe(true);
    expect((await repository.findById(elsewhere.id))?.isInstalled).toBe(true);
  });

  it('deletes one model and the deprecated defaults of one runtime', async () => {
    const one = await repository.create(model());
    expect((await repository.delete(one.id)).id).toBe(one.id);
    await expect(repository.delete(one.id)).rejects.toThrow('LocalModel');

    const runtime = RuntimeType.LLAMA_CPP;
    await repository.create(model({ runtime, name: 'gemma2', tag: '2b' }));
    await repository.create(model({ runtime, name: 'phi4-mini', tag: 'q4' }));
    const kept = await repository.create(model({ runtime, name: 'gemma2', tag: '9b' }));

    expect(await repository.deleteDeprecatedDefaults(runtime)).toBe(2);
    expect(await repository.findById(kept.id)).not.toBeNull();
  });
});
