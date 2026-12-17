import { vi } from 'vitest';

import { Permission, UserRole } from '@claw/shared-types';

import { ResearchOwnershipLabel, ResearchSourceType } from '../../../../generated/prisma';
import { CatalogAdminController } from '../../controllers/catalog-admin.controller';
import { CatalogInternalController } from '../../controllers/catalog-internal.controller';
import { ServiceTokenGuard } from '../../../../app/guards/service-token.guard';
import { catalogListQuerySchema } from '../../dto/catalog-list-query.dto';
import { createCatalogSourceSchema, updateCatalogSourceSchema } from '../../dto/catalog-source.dto';
import { importCatalogProbesSchema } from '../../dto/catalog-import.dto';
import { CatalogAdminService } from '../catalog-admin.service';
import type { CatalogSourceRepository } from '../../repositories/catalog-source.repository';
import type { CatalogAuditService } from '../catalog-audit.service';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'id1',
    domain: 'a.example.com',
    name: 'a.example.com',
    homeUrl: 'https://a.example.com/',
    sourceType: ResearchSourceType.NEWS,
    countries: ['EG'],
    languages: ['ar'],
    ownershipLabel: ResearchOwnershipLabel.UNKNOWN,
    ownershipSource: null,
    feedUrl: null,
    readRoute: null,
    lastVerdict: null,
    lastProbedAt: null,
    successCount: 0,
    failureCount: 0,
    enabled: true,
    isSystem: true,
    ...overrides,
  };
}

function build(existing: ReturnType<typeof row> | null = row()) {
  const repo = {
    findById: vi.fn(() => Promise.resolve(existing)),
    findByDomain: vi.fn(() => Promise.resolve(existing)),
    update: vi.fn((_id: string, data: Record<string, unknown>) =>
      Promise.resolve({ ...existing, ...data }),
    ),
    create: vi.fn((data: Record<string, unknown>) =>
      Promise.resolve({ ...row(), ...data, id: 'new' }),
    ),
    delete: vi.fn(() => Promise.resolve(existing)),
    page: vi.fn(() => Promise.resolve({ rows: [row()], total: 61 })),
  };
  const audit = { record: vi.fn() };
  const service = new CatalogAdminService(
    repo as unknown as CatalogSourceRepository,
    audit as unknown as CatalogAuditService,
  );
  return { service, repo, audit };
}

describe('CatalogAdminService', () => {
  it('pages the list and reports the totals', async () => {
    const { service, repo } = build();
    const result = await service.list(
      catalogListQuerySchema.parse({
        page: '3',
        limit: '25',
        country: 'eg',
        verdict: 'UNPROBED',
        q: ' youm ',
      }),
    );
    expect(repo.page).toHaveBeenCalledWith(
      { search: 'youm', countries: ['EG'], unprobed: true },
      50,
      25,
    );
    expect(result.meta).toEqual({ total: 61, page: 3, limit: 25, totalPages: 3 });
  });

  it('refuses a page size outside 10, 25, 50, 100 and unknown query keys', () => {
    expect(catalogListQuerySchema.safeParse({ limit: '7' }).success).toBe(false);
    expect(catalogListQuerySchema.safeParse({ limit: '100' }).success).toBe(true);
    expect(catalogListQuerySchema.safeParse({ sort: 'x' }).success).toBe(false);
    expect(catalogListQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('adds a source with a normalised domain, and refuses a domain that exists', async () => {
    const { service, repo } = build(null);
    const created = await service.create(
      createCatalogSourceSchema.parse({
        domain: 'https://WWW.Example.org/news',
        countries: ['eg'],
      }),
      'admin1',
    );
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'example.org',
        name: 'example.org',
        isSystem: false,
        updatedBy: 'admin1',
        countries: ['EG'],
      }),
    );
    expect(created.domain).toBe('example.org');
    const taken = build(row());
    await expect(
      taken.service.create(createCatalogSourceSchema.parse({ domain: 'a.example.com' }), 'admin1'),
    ).rejects.toMatchObject({ code: 'NAME_TAKEN' });
  });

  it('refuses an ownership label with no source, on create and on edit', async () => {
    expect(
      createCatalogSourceSchema.safeParse({ domain: 'a.example.com', ownershipLabel: 'STATE' })
        .success,
    ).toBe(false);
    expect(
      createCatalogSourceSchema.safeParse({
        domain: 'a.example.com',
        ownershipLabel: 'STATE',
        ownershipSource: 'Wikipedia: ownership',
      }).success,
    ).toBe(true);
    const { service } = build();
    await expect(
      service.update('id1', { ownershipLabel: ResearchOwnershipLabel.STATE }, 'admin1'),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('edits and audits the field names, not the values', async () => {
    const { service, audit, repo } = build();
    await service.update(
      'id1',
      updateCatalogSourceSchema.parse({ name: 'Youm7', enabled: false }),
      'admin1',
    );
    expect(repo.update).toHaveBeenCalledWith('id1', {
      name: 'Youm7',
      enabled: false,
      updatedBy: 'admin1',
    });
    expect(audit.record).toHaveBeenCalledWith(
      'research.catalog.source.update',
      'admin1',
      expect.any(String),
      { domain: 'a.example.com', fields: ['enabled', 'name'] },
    );
  });

  it('switches a seeded row off instead of deleting it, and deletes an admin row', async () => {
    const seeded = build(row({ isSystem: true }));
    await seeded.service.remove('id1', 'admin1');
    expect(seeded.repo.delete).not.toHaveBeenCalled();
    expect(seeded.repo.update).toHaveBeenCalledWith('id1', { enabled: false, updatedBy: 'admin1' });
    const own = build(row({ isSystem: false }));
    await expect(own.service.remove('id1', 'admin1')).resolves.toBeNull();
    expect(own.repo.delete).toHaveBeenCalledWith('id1');
  });

  it('answers 404 for an unknown id', async () => {
    await expect(build(null).service.getById('nope')).rejects.toMatchObject({
      code: 'RESEARCHCATALOGSOURCE_NOT_FOUND',
    });
  });

  it('validates what an admin sends: strict keys, bad country, bad feed address', () => {
    expect(updateCatalogSourceSchema.safeParse({}).success).toBe(false);
    expect(updateCatalogSourceSchema.safeParse({ domain: 'x.com' }).success).toBe(false);
    expect(updateCatalogSourceSchema.safeParse({ countries: ['EGY'] }).success).toBe(false);
    expect(updateCatalogSourceSchema.safeParse({ feedUrl: 'javascript:alert(1)' }).success).toBe(
      false,
    );
    expect(
      updateCatalogSourceSchema.safeParse({ feedUrl: 'https://u:p@a.example.com/feed' }).success,
    ).toBe(false);
    expect(
      updateCatalogSourceSchema.safeParse({ feedUrl: 'https://a.example.com/feed' }).success,
    ).toBe(true);
  });

  it('bounds an import: at most 500 sites per call, a known verdict, no extra keys', () => {
    const site = { domain: 'a.example.com', verdict: 'READ_FEED' };
    expect(
      importCatalogProbesSchema.safeParse({ runId: 'r1', vantage: 'dev', sites: [site] }).success,
    ).toBe(true);
    expect(
      importCatalogProbesSchema.safeParse({
        runId: 'r1',
        vantage: 'dev',
        sites: Array.from({ length: 501 }, () => site),
      }).success,
    ).toBe(false);
    expect(
      importCatalogProbesSchema.safeParse({
        runId: 'r1',
        vantage: 'dev',
        sites: [{ ...site, verdict: 'GREAT' }],
      }).success,
    ).toBe(false);
    expect(
      importCatalogProbesSchema.safeParse({
        runId: 'r1',
        vantage: 'dev',
        sites: [{ ...site, pageText: 'x' }],
      }).success,
    ).toBe(false);
    expect(
      importCatalogProbesSchema.safeParse({ runId: 'r1', vantage: 'dev', sites: [] }).success,
    ).toBe(false);
  });
});

describe('catalogue routes are protected', () => {
  it('admin routes are admin-only with RESEARCH_PROVIDERS_MANAGE on the whole controller', () => {
    expect(Reflect.getMetadata('roles', CatalogAdminController)).toEqual([UserRole.ADMIN]);
    expect(Reflect.getMetadata('claw:require-permissions', CatalogAdminController)).toEqual([
      Permission.RESEARCH_PROVIDERS_MANAGE,
    ]);
  });

  it('internal routes need the service token and refuse a user token or a missing header', () => {
    const guards = Reflect.getMetadata('__guards__', CatalogInternalController) as unknown[];
    expect(guards).toContain(ServiceTokenGuard);
    const guard = new ServiceTokenGuard();
    const context = (authorization?: string) =>
      ({ switchToHttp: () => ({ getRequest: () => ({ headers: { authorization } }) }) }) as never;
    expect(() => guard.canActivate(context())).toThrow();
    expect(() => guard.canActivate(context('Bearer user-jwt'))).toThrow();
  });
});
