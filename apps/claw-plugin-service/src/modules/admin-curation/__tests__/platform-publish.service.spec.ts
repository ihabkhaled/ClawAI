import { describe, expect, it, vi } from 'vitest';

import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { PlatformReadinessManager } from '../../platform-connections/managers/platform-readiness.manager';
import { PLATFORM_SEEDS } from '../constants/platform-seeds';
import { UNVERIFIED_SERVER_URL } from '../constants/curated-seeds.constants';
import { CURATED_PLACEHOLDER_TOOL } from '../constants/curation.constants';
import { publishReadyBodySchema } from '../dto/curation.dto';
import { PlatformAppMode } from '../types/platform-seed.types';
import { PlatformPublishOutcome } from '../types/platform-publish.types';
import { platformAppMode } from '../utilities/platform-seed-auth.utility';
import { PlatformPublishService } from '../services/platform-publish.service';
import { PlatformSeederService } from '../services/platform-seeder.service';
import { type FakeMcpOptions } from '../../mcp-servers/__tests__/fake-mcp-server';
import { buildHarness, SEARCH_TOOL } from './curation-fixtures';

const ADMIN_ID = 'admin-1';
const EVERY_SEED = PLATFORM_SEEDS.map((seed) => seed.slug);
const OPEN = { dryRun: false, includeSignInOnly: true, slugs: EVERY_SEED };

const modeOf = (slug: string): PlatformAppMode | undefined => {
  const seed = PLATFORM_SEEDS.find((candidate) => candidate.slug === slug);
  return seed === undefined ? undefined : platformAppMode(seed.signIn);
};
const firstWith = (mode: PlatformAppMode, skip: string[] = []): string => {
  const seed = PLATFORM_SEEDS.find(
    (candidate) => modeOf(candidate.slug) === mode && !skip.includes(candidate.slug),
  );
  if (seed === undefined) throw new Error(`no seed in mode ${mode}`);
  return seed.slug;
};

async function build(
  slugs: string[],
  options: FakeMcpOptions = { tools: [SEARCH_TOOL] },
  max = 25,
  appSlugs: string[] = [],
  signInWorks = true,
  app: { authorizeUrl: string | null; tokenUrl: string | null } | null = null,
) {
  const harness = buildHarness(options);
  const seeder = new PlatformSeederService(
    harness.repository as never,
    harness.manifests,
    harness.audit,
  );
  await seeder.seed();
  for (const slug of [...harness.repository.records.keys()]) {
    if (!slugs.includes(slug)) harness.repository.records.delete(slug);
  }
  harness.auditRepository.write.mockClear();
  const readiness = new PlatformReadinessManager({
    slugsWithApp: async () => new Set(appSlugs),
  } as never);
  const settings = { loadBulkProbeMax: vi.fn(async () => max) };
  const discovery = {
    canSelfRegister: vi.fn(async () => signInWorks),
    endpointsFor: vi.fn(async () => (signInWorks ? {} : null)),
  };
  const service = new PlatformPublishService(
    harness.repository as never,
    harness.manifests,
    harness.probe,
    readiness,
    settings as never,
    harness.audit,
    discovery as never,
    { forSlug: vi.fn(async () => app) } as never,
  );
  return { ...harness, service, settings, discovery };
}

describe('PlatformPublishService', () => {
  const open = firstWith(PlatformAppMode.NONE);
  const discovery = firstWith(PlatformAppMode.DISCOVERY);
  const needsApp = firstWith(PlatformAppMode.ADMIN_APP);

  it('publishes a platform whose tools it could read, with risk by name', async () => {
    const { service, repository, auditRepository } = await build([open], {
      tools: [
        SEARCH_TOOL,
        { name: 'delete_page', description: 'Deletes.', inputSchema: { type: 'object' } },
        { name: 'send_message', description: 'Sends.', inputSchema: { type: 'object' } },
      ],
    });
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result).toMatchObject({ checked: 1, published: 1, failed: 0, remaining: 0 });
    const record = repository.records.get(open);
    expect(record).toMatchObject({
      status: CatalogStatus.PUBLISHED,
      globallyEnabled: true,
      needsVerification: false,
    });
    const risks = Object.fromEntries(
      (record?.current?.manifest as PluginManifest | undefined)?.tools.map((tool) => [
        tool.name,
        tool.riskLevel,
      ]) ?? [],
    );
    expect(risks).toEqual({
      search_docs: RiskLevel.WRITE,
      delete_page: RiskLevel.DESTRUCTIVE,
      send_message: RiskLevel.WRITE,
    });
    expect(auditRepository.write).toHaveBeenCalledTimes(1);
  });

  it('keeps a platform hidden when nobody could sign in to it, dry run included', async () => {
    const wall: FakeMcpOptions = { httpFailure: { initialize: 401 } };
    const { service, repository, discovery: probe } = await build([discovery], wall, 25, [], false);
    for (const dryRun of [true, false]) {
      const result = await service.run(ADMIN_ID, { ...OPEN, dryRun });
      expect(result).toMatchObject({ signInOnly: 0, published: 0, failed: 1 });
      expect(result.rows[0]).toMatchObject({
        outcome: PlatformPublishOutcome.PROBE_FAILED,
        reason: 'SIGN_IN_UNAVAILABLE',
      });
    }
    expect(probe.canSelfRegister).toHaveBeenCalledTimes(2);
    expect(repository.records.get(discovery)).toMatchObject({
      status: CatalogStatus.DRAFT,
      globallyEnabled: false,
    });
  });

  it('publishes only the platforms the administrator named', async () => {
    const { service, repository } = await build([open, discovery]);
    const result = await service.run(ADMIN_ID, { ...OPEN, slugs: [open] });
    expect(result).toMatchObject({ checked: 1, published: 1, remaining: 0 });
    expect(result.rows.map((row) => row.slug)).toEqual([open]);
    expect(repository.records.get(discovery)).toMatchObject({
      status: CatalogStatus.DRAFT,
      globallyEnabled: false,
    });
  });

  it('refuses a missing list, so one call can never publish every draft', () => {
    expect(publishReadyBodySchema.safeParse({}).success).toBe(false);
    expect(publishReadyBodySchema.safeParse({ dryRun: true }).success).toBe(false);
  });

  it('refuses a list that is empty or not made of slugs', () => {
    expect(publishReadyBodySchema.safeParse({ slugs: [] }).success).toBe(false);
    expect(publishReadyBodySchema.safeParse({ slugs: ['../x'] }).success).toBe(false);
    expect(publishReadyBodySchema.safeParse({ slugs: ['github'] }).success).toBe(true);
  });

  it('writes nothing in a dry run', async () => {
    const { service, repository, auditRepository } = await build([open]);
    const result = await service.run(ADMIN_ID, { ...OPEN, dryRun: true });
    expect(result.rows[0]?.outcome).toBe(PlatformPublishOutcome.READY);
    expect(repository.records.get(open)).toMatchObject({
      status: CatalogStatus.DRAFT,
      globallyEnabled: false,
    });
    expect(auditRepository.write).not.toHaveBeenCalled();
  });

  it('leaves a platform that needs an admin app alone until the app exists', async () => {
    const first = await build([needsApp]);
    const before = await first.service.run(ADMIN_ID, OPEN);
    expect(before.rows[0]).toMatchObject({
      outcome: PlatformPublishOutcome.NEEDS_ADMIN_APP,
      toolCount: 0,
    });
    expect(before.notReady).toBe(1);
    expect(first.transport.seen).toEqual([]);
    expect(first.repository.records.get(needsApp)?.status).toBe(CatalogStatus.DRAFT);
    const second = await build([needsApp], { tools: [SEARCH_TOOL] }, 25, [needsApp]);
    expect((await second.service.run(ADMIN_ID, OPEN)).checked).toBe(1);
  });

  it('publishes a sign-in-only platform when the server asks for a sign-in', async () => {
    const { service, repository } = await build([discovery], { httpFailure: { initialize: 401 } });
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result).toMatchObject({ signInOnly: 1, published: 0 });
    const record = repository.records.get(discovery);
    expect(record?.globallyEnabled).toBe(true);
    expect(record?.current?.tools).toEqual([
      expect.objectContaining({ name: CURATED_PLACEHOLDER_TOOL, disabledByAdmin: true }),
    ]);
  });

  it('publishes a platform sign-in-only, not with tools dropped, when some of its tool names are not plain', async () => {
    const { service, repository } = await build([open], {
      tools: [
        SEARCH_TOOL,
        { name: 'getJiraIssue', description: 'Reads one.', inputSchema: { type: 'object' } },
        { name: 'notion-search', description: 'Searches.', inputSchema: { type: 'object' } },
      ],
    });
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result).toMatchObject({ signInOnly: 1, published: 0, failed: 0 });
    expect(result.rows[0]).toMatchObject({
      outcome: PlatformPublishOutcome.PUBLISHED_SIGN_IN_ONLY,
    });
    expect(repository.records.get(open)?.current?.tools).toEqual([
      expect.objectContaining({ name: CURATED_PLACEHOLDER_TOOL, disabledByAdmin: true }),
    ]);
  });

  it('a platform whose every tool has a capital or a hyphen is not reported as having no tools', async () => {
    const { service } = await build([open], {
      tools: [{ name: 'getJiraIssue', description: 'Reads.', inputSchema: { type: 'object' } }],
    });
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result.rows[0]?.outcome).toBe(PlatformPublishOutcome.PUBLISHED_SIGN_IN_ONLY);
  });

  it('keeps a sign-in-only platform a draft when the admin did not allow it', async () => {
    const { service, repository } = await build([discovery], { httpFailure: { initialize: 401 } });
    const result = await service.run(ADMIN_ID, { ...OPEN, includeSignInOnly: false });
    expect(result.failed).toBe(1);
    expect(repository.records.get(discovery)?.status).toBe(CatalogStatus.DRAFT);
  });

  it('leaves a platform that does not answer a draft, with a short reason', async () => {
    const { service, repository } = await build([open], { httpFailure: { initialize: 500 } });
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result.failed).toBe(1);
    expect(result.rows[0]?.outcome).toBe(PlatformPublishOutcome.PROBE_FAILED);
    expect(result.rows[0]?.reason ?? '').toMatch(/^[A-Z_]+$/);
    expect(repository.records.get(open)?.status).toBe(CatalogStatus.DRAFT);
  });

  it('is stopped by an admin deny rule', async () => {
    const { service, repository, policy } = await build([open]);
    vi.spyOn(policy, 'assertAllowed').mockRejectedValue(
      new (await import('@nestjs/common')).ForbiddenException(),
    );
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result.rows[0]?.outcome).toBe(PlatformPublishOutcome.BLOCKED);
    expect(repository.records.get(open)?.globallyEnabled).toBe(false);
  });

  it('probes at most the per-run cap and reports what is left', async () => {
    const second = firstWith(PlatformAppMode.NONE, [open]);
    const { service, transport } = await build([open, second], { tools: [SEARCH_TOOL] }, 1);
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result).toMatchObject({ checked: 1, remaining: 1 });
    expect(new Set(transport.seen.map((request) => request.host)).size).toBe(1);
  });

  it('does not starve: platforms that keep failing do not take every run (kg item 5)', async () => {
    const second = firstWith(PlatformAppMode.NONE, [open]);
    const { service } = await build([open, second], { httpFailure: { initialize: 500 } }, 1);

    const first = await service.run(ADMIN_ID, OPEN);
    const next = await service.run(ADMIN_ID, OPEN);
    const third = await service.run(ADMIN_ID, OPEN);

    expect(first.rows[0]?.outcome).toBe(PlatformPublishOutcome.PROBE_FAILED);
    // The one tried least recently goes first, so the second run reaches the platform the first one did not.
    expect(next.rows[0]?.slug).not.toBe(first.rows[0]?.slug);
    expect(third.rows[0]?.slug).toBe(first.rows[0]?.slug);
  });

  it('a dry run does not count as a try', async () => {
    const second = firstWith(PlatformAppMode.NONE, [open]);
    const { service } = await build([open, second], { httpFailure: { initialize: 500 } }, 1);

    const dry = await service.run(ADMIN_ID, { ...OPEN, dryRun: true });
    const again = await service.run(ADMIN_ID, { ...OPEN, dryRun: true });

    expect(again.rows[0]?.slug).toBe(dry.rows[0]?.slug);
  });

  it('never probes a stand-in address', async () => {
    const { service, repository, transport } = await build([open]);
    const record = repository.records.get(open);
    if (record?.current === undefined || record.current === null) throw new Error('no version');
    const manifest = record.current.manifest as PluginManifest;
    if (manifest.runtime.kind !== 'MCP_REMOTE') throw new Error('not remote');
    manifest.runtime.server.url = UNVERIFIED_SERVER_URL;
    const result = await service.run(ADMIN_ID, OPEN);
    expect(result.checked).toBe(0);
    expect(transport.seen).toEqual([]);
  });

  it('skips an entry an admin already published', async () => {
    const { service, repository, transport } = await build([open]);
    const record = repository.records.get(open);
    if (record === undefined) throw new Error('missing');
    record.status = CatalogStatus.PUBLISHED;
    record.needsVerification = false;
    await service.run(ADMIN_ID, OPEN);
    expect(transport.seen).toEqual([]);
  });

  describe('a server that names another origin (Slack)', () => {
    const wall: FakeMcpOptions = { httpFailure: { initialize: 401 } };
    const saved = {
      authorizeUrl: 'https://vendor.example.com/oauth/authorize',
      tokenUrl: 'https://vendor.example.com/oauth/token',
    };

    it('is publishable when the admin saved both sign-in addresses on the app', async () => {
      const { service, discovery: probe } = await build(
        ['slack'],
        wall,
        25,
        ['slack'],
        false,
        saved,
      );
      const result = await service.run(ADMIN_ID, OPEN);
      expect(result).toMatchObject({ signInOnly: 1, failed: 0 });
      expect(probe.endpointsFor).not.toHaveBeenCalled();
    });

    it.each([
      ['no address', { authorizeUrl: null, tokenUrl: null }],
      ['only the authorize address', { authorizeUrl: saved.authorizeUrl, tokenUrl: null }],
      ['only the token address', { authorizeUrl: null, tokenUrl: saved.tokenUrl }],
    ])('stays hidden when the app has %s', async (_name, app) => {
      const { service, discovery: probe } = await build(['slack'], wall, 25, ['slack'], false, app);
      const result = await service.run(ADMIN_ID, OPEN);
      expect(result.rows[0]).toMatchObject({ reason: 'SIGN_IN_UNAVAILABLE' });
      expect(probe.endpointsFor).toHaveBeenCalledTimes(1);
    });
  });
});
