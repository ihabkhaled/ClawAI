import { vi } from 'vitest';

import { ResearchProbeVerdict } from '../../../../generated/prisma';
import { importCatalogProbesSchema } from '../../dto/catalog-import.dto';
import { CatalogImportService } from '../catalog-import.service';
import type { PlatformContentScanClient } from '../../../platform-content/clients/platform-content-scan.client';
import type { CatalogProbeRepository } from '../../repositories/catalog-probe.repository';
import type { CatalogSourceRepository } from '../../repositories/catalog-source.repository';
import type { CatalogAuditService } from '../catalog-audit.service';

const SITE = { domain: 'a.example.com', verdict: 'READ_FEED', probes: [] };
const BODY = { runId: 'r1', vantage: 'admin-upload', sites: [SITE] };

function build(scan: unknown = { clean: true }) {
  const scanner = { scan: vi.fn(() => Promise.resolve(scan)) };
  const sources = {
    findManyByDomains: vi.fn(() => Promise.resolve([{ id: 's1', domain: 'a.example.com' }])),
    recordProbe: vi.fn(() => Promise.resolve({})),
  };
  const probes = { createMany: vi.fn(() => Promise.resolve(0)) };
  const audit = { record: vi.fn() };
  const service = new CatalogImportService(
    sources as unknown as CatalogSourceRepository,
    probes as unknown as CatalogProbeRepository,
    audit as unknown as CatalogAuditService,
    scanner as unknown as PlatformContentScanClient,
  );
  return { service, sources, probes, audit, scanner };
}

const parsed = (body: unknown) => importCatalogProbesSchema.parse(body);

describe('catalogue import: preview and abuse (rule 73)', () => {
  it('a preview scans the content but writes nothing and records no audit line', async () => {
    const { service, sources, probes, audit, scanner } = build();
    const summary = await service.importProbes(parsed({ ...BODY, dryRun: true }), 'admin1');
    expect(summary).toEqual({
      received: 1,
      updated: 1,
      unknownDomains: [],
      rejected: 0,
      dryRun: true,
    });
    expect(scanner.scan).toHaveBeenCalledTimes(1);
    expect(sources.recordProbe).not.toHaveBeenCalled();
    expect(probes.createMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('the scanner sees the stored bytes, not the preview flag', async () => {
    const { service, scanner } = build();
    await service.importProbes(parsed({ ...BODY, dryRun: true }), 'admin1');
    const sent = (scanner.scan.mock.calls[0] as unknown as [{ bytes: Buffer }])[0].bytes.toString(
      'utf8',
    );
    expect(sent).not.toContain('dryRun');
    expect(sent).toContain('a.example.com');
  });

  it('refuses a body the scanner calls not clean (422) and stores nothing, in preview and import alike', async () => {
    for (const dryRun of [true, false]) {
      const { service, sources, probes } = build({ clean: false, reason: 'infected' });
      await expect(service.importProbes(parsed({ ...BODY, dryRun }), 'a')).rejects.toMatchObject({
        status: 422,
      });
      expect(sources.recordProbe).not.toHaveBeenCalled();
      expect(probes.createMany).not.toHaveBeenCalled();
    }
  });

  it('refuses when the scanner is down or unsure (503): no verdict is never a pass', async () => {
    const { service, sources } = build({ clean: false, reason: 'scanner unavailable' });
    await expect(service.importProbes(parsed(BODY), 'a')).rejects.toMatchObject({ status: 503 });
    expect(sources.recordProbe).not.toHaveBeenCalled();
  });

  it('refuses a body over the scan size cap (413) before it calls the scanner', async () => {
    const { service, scanner } = build();
    const huge = { ...BODY, sites: [{ ...SITE, domain: 'a'.repeat(16_000_000) }] };
    await expect(service.importProbes(huge as never, 'a')).rejects.toMatchObject({ status: 413 });
    expect(scanner.scan).not.toHaveBeenCalled();
  });

  it('reports a domain the catalogue does not know and never creates it', async () => {
    const { service, sources } = build();
    const summary = await service.importProbes(
      parsed({
        ...BODY,
        sites: [SITE, { domain: 'new.example.net', verdict: 'DEAD', probes: [] }],
      }),
      'a',
    );
    expect(summary.unknownDomains).toEqual(['new.example.net']);
    expect(sources.recordProbe).toHaveBeenCalledTimes(1);
  });
});

describe('catalogue import: what the schema refuses', () => {
  const refused = (body: unknown): boolean => !importCatalogProbesSchema.safeParse(body).success;

  it('refuses unknown keys at every level (strict)', () => {
    expect(refused({ ...BODY, extra: 1 })).toBe(true);
    expect(refused({ ...BODY, sites: [{ ...SITE, extra: 1 }] })).toBe(true);
    expect(
      refused({
        ...BODY,
        sites: [{ ...SITE, probes: [{ url: 'u', method: 'm', verdict: 'DEAD', x: 1 }] }],
      }),
    ).toBe(true);
  });

  it('refuses a prototype-pollution key and never lets it reach the parsed object', () => {
    const body = JSON.parse('{"runId":"r","vantage":"v","sites":[],"__proto__":{"polluted":true}}');
    expect(refused(body)).toBe(true);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('refuses more than 500 sites, an empty list, and more than 60 probes for one site', () => {
    expect(refused({ ...BODY, sites: Array.from({ length: 501 }, () => SITE) })).toBe(true);
    expect(refused({ ...BODY, sites: [] })).toBe(true);
    const probe = { url: 'https://a.example.com/', method: 'M1', verdict: 'DEAD' };
    expect(
      refused({ ...BODY, sites: [{ ...SITE, probes: Array.from({ length: 61 }, () => probe) }] }),
    ).toBe(true);
  });

  it('refuses a domain that is a path, an address or a script, and a verdict the catalogue does not know', () => {
    for (const domain of ['../../etc/passwd', '127.0.0.1', 'javascript:alert(1)', 'a b.com', '']) {
      expect(refused({ ...BODY, sites: [{ ...SITE, domain }] }), domain).toBe(true);
    }
    expect(refused({ ...BODY, sites: [{ ...SITE, verdict: 'READ_EVERYTHING' }] })).toBe(true);
    expect(
      parsed({ ...BODY, sites: [{ ...SITE, domain: 'https://WWW.Example.com/x' }] }).sites[0]
        ?.domain,
    ).toBe('example.com');
  });

  it('refuses a feed address that is not plain http(s), carries a login, or is longer than the bound', () => {
    for (const feedUrl of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://user:pw@a.example.com/f',
      `https://a.example.com/${'a'.repeat(2100)}`,
    ]) {
      expect(refused({ ...BODY, sites: [{ ...SITE, feedUrl }] }), feedUrl).toBe(true);
    }
  });

  it('refuses out-of-range numbers and an over-long reason on a probe', () => {
    const probe = {
      url: 'https://a.example.com/',
      method: 'M1',
      verdict: ResearchProbeVerdict.DEAD,
    };
    for (const bad of [
      { httpStatus: 1000 },
      { httpStatus: -1 },
      { textChars: -5 },
      { latencyMs: 9_999_999_999 },
      { reason: 'x'.repeat(301) },
    ]) {
      expect(refused({ ...BODY, sites: [{ ...SITE, probes: [{ ...probe, ...bad }] }] })).toBe(true);
    }
  });
});
