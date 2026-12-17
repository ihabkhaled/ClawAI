import { vi } from 'vitest';

import {
  ResearchProbeVerdict,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../../generated/prisma';
import { CatalogFetchFailure } from '../../enums/catalog-fetch-failure.enum';
import { CatalogProtocol } from '../../enums/catalog-protocol.enum';
import { isReadVerdict, verdictOfRead } from '../../utilities/catalog-verdict.utility';
import {
  catalogCandidatesQuerySchema,
  catalogSourcesQuerySchema,
} from '../../dto/catalog-query.dto';
import { CatalogImportService } from '../catalog-import.service';
import { CatalogProbeService } from '../catalog-probe.service';
import { CatalogQueryService } from '../catalog-query.service';
import type { PlatformContentScanClient } from '../../../platform-content/clients/platform-content-scan.client';
import type { CatalogReaderManager } from '../../managers/catalog-reader.manager';
import type { CatalogProbeRepository } from '../../repositories/catalog-probe.repository';
import type { CatalogSourceRepository } from '../../repositories/catalog-source.repository';
import type { CatalogAdminService } from '../catalog-admin.service';
import type { CatalogAuditService } from '../catalog-audit.service';
import type { CatalogFetcherService } from '../catalog-fetcher.service';
import type { CatalogSettingsService } from '../catalog-settings.service';

const SOURCE = {
  id: 's1',
  domain: 'a.example.com',
  homeUrl: 'https://a.example.com/',
  feedUrl: null,
  sourceType: ResearchSourceType.NEWS,
  countries: ['EG'],
  languages: ['ar'],
  ownershipLabel: 'UNKNOWN',
  ownershipSource: null,
  readRoute: null,
  lastVerdict: null,
  name: 'a',
};
const LIMITS = { maxItems: 10, maxChars: 1000, maxAttempts: 8 };

describe('verdictOfRead', () => {
  const ok = [{ protocol: CatalogProtocol.RSS, url: 'u', ok: true, reason: null }];

  it('maps the route of a read to its verdict', () => {
    const read = (route: ResearchReadRoute) => ({
      protocol: CatalogProtocol.RSS,
      route,
      feedUrl: 'f',
      items: [],
    });
    expect(verdictOfRead(read(ResearchReadRoute.FEED), ok, undefined)).toBe(
      ResearchProbeVerdict.READ_FEED,
    );
    expect(verdictOfRead(read(ResearchReadRoute.API), ok, undefined)).toBe(
      ResearchProbeVerdict.READ_API,
    );
    expect(verdictOfRead(read(ResearchReadRoute.LIVE), ok, undefined)).toBe(
      ResearchProbeVerdict.READ_LIVE,
    );
  });

  it('records a reachable page with no list as metadata only, a refusal as blocked, nothing as dead', () => {
    expect(verdictOfRead(null, ok, undefined)).toBe(ResearchProbeVerdict.METADATA_ONLY);
    expect(verdictOfRead(null, [], CatalogFetchFailure.REFUSED)).toBe(ResearchProbeVerdict.BLOCKED);
    expect(verdictOfRead(null, [], CatalogFetchFailure.UNREADABLE)).toBe(ResearchProbeVerdict.DEAD);
    expect(isReadVerdict(ResearchProbeVerdict.READ_FEED)).toBe(true);
    expect(isReadVerdict(ResearchProbeVerdict.BLOCKED)).toBe(false);
  });
});

describe('CatalogProbeService.probeNow', () => {
  function build(run: unknown) {
    const sources = { recordProbe: vi.fn(() => Promise.resolve(SOURCE)) };
    const probes = { createMany: vi.fn(() => Promise.resolve(1)) };
    const audit = { record: vi.fn() };
    const fetcherFor = vi.fn(() => vi.fn());
    const service = new CatalogProbeService(
      { loadOrThrow: vi.fn(() => Promise.resolve(SOURCE)) } as unknown as CatalogAdminService,
      sources as unknown as CatalogSourceRepository,
      probes as unknown as CatalogProbeRepository,
      { read: vi.fn(() => Promise.resolve(run)) } as unknown as CatalogReaderManager,
      { forUser: fetcherFor } as unknown as CatalogFetcherService,
      { readLimits: () => LIMITS } as unknown as CatalogSettingsService,
      audit as unknown as CatalogAuditService,
    );
    return { service, sources, probes, audit, fetcherFor };
  }

  it('saves a working feed, the route and a success on the row, one probe row per request, and audits', async () => {
    const { service, sources, probes, audit, fetcherFor } = build({
      result: {
        protocol: CatalogProtocol.RSS,
        route: ResearchReadRoute.FEED,
        feedUrl: 'https://a.example.com/feed',
        items: [{}, {}],
      },
      attempts: [
        {
          protocol: CatalogProtocol.RSS,
          url: 'https://a.example.com/feed',
          ok: true,
          reason: null,
        },
      ],
      oembedUrl: null,
    });
    const outcome = await service.probeNow('s1', 'admin1');
    expect(fetcherFor).toHaveBeenCalledWith('admin1', expect.any(Map));
    expect(outcome).toMatchObject({ verdict: 'READ_FEED', itemCount: 2, protocol: 'RSS' });
    expect(sources.recordProbe).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({
        verdict: 'READ_FEED',
        route: 'FEED',
        feedUrl: 'https://a.example.com/feed',
        success: true,
      }),
    );
    expect(probes.createMany).toHaveBeenCalledWith([
      expect.objectContaining({ sourceId: 's1', vantage: 'product-fetch', method: 'RSS' }),
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      'research.catalog.source.probe',
      'admin1',
      expect.any(String),
      { domain: 'a.example.com', verdict: 'READ_FEED' },
    );
  });

  it('records a dead site as a failure without a feed', async () => {
    const { service, sources } = build({ result: null, attempts: [], oembedUrl: null });
    const outcome = await service.probeNow('s1', 'admin1');
    expect(outcome.verdict).toBe('DEAD');
    expect(sources.recordProbe).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ success: false, feedUrl: null }),
    );
  });
});

function buildImport(scan: unknown = { clean: true }) {
  const scanner = { scan: vi.fn(() => Promise.resolve(scan)) };
  const sources = {
    findManyByDomains: vi.fn(() => Promise.resolve([{ id: 's1', domain: 'a.example.com' }])),
    recordProbe: vi.fn(() => Promise.resolve(SOURCE)),
  };
  const probes = { createMany: vi.fn(() => Promise.resolve(1)) };
  const audit = { record: vi.fn() };
  return {
    sources,
    probes,
    audit,
    scanner,
    service: new CatalogImportService(
      sources as unknown as CatalogSourceRepository,
      probes as unknown as CatalogProbeRepository,
      audit as unknown as CatalogAuditService,
      scanner as unknown as PlatformContentScanClient,
    ),
  };
}

describe('CatalogImportService', () => {
  it('updates known sources, reports unknown domains and never creates one', async () => {
    const { service, sources, probes, audit } = buildImport();
    const summary = await service.importProbes(
      {
        runId: 'r1',
        vantage: 'dev',
        sites: [
          {
            domain: 'a.example.com',
            verdict: ResearchProbeVerdict.READ_FEED,
            route: ResearchReadRoute.FEED,
            feedUrl: 'https://a.example.com/rss',
            probes: [
              {
                url: 'https://a.example.com/',
                method: 'M1',
                verdict: ResearchProbeVerdict.READ_LIVE,
                httpStatus: 200,
                textChars: 900,
                latencyMs: 120,
                reason: null,
              },
            ],
          },
          { domain: 'unknown.example.net', verdict: ResearchProbeVerdict.DEAD, probes: [] },
        ],
      },
      'admin1',
    );
    expect(summary).toEqual({
      received: 2,
      updated: 1,
      unknownDomains: ['unknown.example.net'],
      rejected: 1,
    });
    expect(sources.recordProbe).toHaveBeenCalledTimes(1);
    expect(probes.createMany).toHaveBeenCalledWith([
      expect.objectContaining({ runId: 'r1', vantage: 'dev', method: 'M1', textChars: 900 }),
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      'research.catalog.probes.import',
      'admin1',
      expect.any(String),
      expect.objectContaining({ received: 2, updated: 1 }),
    );
  });
});

describe('CatalogImportService scan (rule 73)', () => {
  const body = {
    runId: 'r1',
    vantage: 'dev',
    sites: [{ domain: 'a.example.com', verdict: ResearchProbeVerdict.DEAD, probes: [] }],
  };

  it('scans the content before any row is read or written, then goes on when clean', async () => {
    const { service, scanner, sources } = buildImport({ clean: true });
    await service.importProbes(body, 'admin1');
    expect(scanner.scan).toHaveBeenCalledTimes(1);
    const sent = (
      scanner.scan.mock.calls[0] as unknown as [{ bytes: Buffer; filename: string }]
    )[0];
    expect(sent.filename).toBe('catalog-probes.json');
    expect(sent.bytes.toString('utf8')).toContain('a.example.com');
    expect(scanner.scan.mock.invocationCallOrder[0]).toBeLessThan(
      sources.findManyByDomains.mock.invocationCallOrder[0] ?? Infinity,
    );
  });

  it('refuses infected content with 422 and stores nothing', async () => {
    const { service, sources, probes } = buildImport({
      clean: false,
      reason: 'scan answered HTTP 422',
    });
    await expect(service.importProbes(body, 'admin1')).rejects.toMatchObject({ status: 422 });
    expect(sources.findManyByDomains).not.toHaveBeenCalled();
    expect(sources.recordProbe).not.toHaveBeenCalled();
    expect(probes.createMany).not.toHaveBeenCalled();
  });

  it('refuses with 503 when the scanner is down or unsure, and stores nothing', async () => {
    for (const reason of ['scanner unavailable', 'scan answered HTTP 503']) {
      const { service, sources } = buildImport({ clean: false, reason });
      await expect(service.importProbes(body, 'admin1')).rejects.toMatchObject({ status: 503 });
      expect(sources.recordProbe).not.toHaveBeenCalled();
    }
  });
});

describe('CatalogQueryService', () => {
  function build(items: number) {
    const pick = vi.fn(() =>
      Promise.resolve([
        SOURCE,
        { ...SOURCE, id: 's2', domain: 'b.example.com', homeUrl: 'https://b.example.com/' },
      ]),
    );
    const read = vi.fn((..._args: unknown[]) =>
      Promise.resolve({
        result: {
          protocol: 'RSS',
          route: 'FEED',
          feedUrl: 'f',
          items: Array.from({ length: items }, (_v, i) => ({
            url: `https://a.example.com/${String(i)}`,
            title: 'T',
            publishedAt: null,
            summary: null,
          })),
        },
        attempts: [],
        oembedUrl: null,
      }),
    );
    const service = new CatalogQueryService(
      { pick } as unknown as CatalogSourceRepository,
      { read } as unknown as CatalogReaderManager,
      { forUser: () => vi.fn() } as unknown as CatalogFetcherService,
      {
        readLimits: () => LIMITS,
        sourcesPerRequestMax: () => 100,
        candidatesPerSource: () => 3,
      } as unknown as CatalogSettingsService,
    );
    return { service, pick, read };
  }

  it('picks sources for countries, languages and types, capped by the setting', async () => {
    const { service, pick } = build(0);
    const query = catalogSourcesQuerySchema.parse({
      countries: 'eg,SA',
      languages: 'ar',
      types: 'NEWS,AGENCY',
      limit: '5000',
    });
    const briefs = await service.sourcesFor(query);
    expect(pick).toHaveBeenCalledWith(
      { countries: ['EG', 'SA'], languages: ['ar'], types: ['NEWS', 'AGENCY'] },
      100,
    );
    expect(briefs[0]).not.toHaveProperty('successCount');
  });

  it('turns feed items into candidates, at most the per-source number, with the source facts', async () => {
    const { service, pick, read } = build(8);
    const query = catalogCandidatesQuerySchema.parse({ userId: 'u1', countries: 'EG' });
    const candidates = await service.candidatesFor(query);
    expect(pick).toHaveBeenCalledWith({ countries: ['EG'], withFeedOnly: true }, 100);
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls[0]?.[2]).toEqual({ ...LIMITS, maxAttempts: 2 });
    expect(candidates).toHaveLength(6);
    expect(candidates[0]).toMatchObject({
      domain: 'a.example.com',
      discoveredVia: 'CATALOG_FEED',
      countries: ['EG'],
      sourceType: 'NEWS',
    });
  });

  it('refuses a malformed filter: a bad country, an unknown type, an unknown key, a missing user', () => {
    expect(catalogSourcesQuerySchema.safeParse({ countries: 'EGY' }).success).toBe(false);
    expect(catalogSourcesQuerySchema.safeParse({ types: 'SHOP' }).success).toBe(false);
    expect(catalogSourcesQuerySchema.safeParse({ where: '1=1' }).success).toBe(false);
    expect(catalogCandidatesQuerySchema.safeParse({ countries: 'EG' }).success).toBe(false);
  });
});
