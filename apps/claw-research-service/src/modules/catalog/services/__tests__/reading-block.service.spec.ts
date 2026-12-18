import { vi } from 'vitest';

import { DomainPolicyOutcome } from '../../../fetch/enums/domain-policy-outcome.enum';
import { evaluateDomainPolicy } from '../../../fetch/utilities/domain-policy.utility';
import { setAdminBlockedDomains } from '../../../fetch/utilities/reading-block-registry.utility';
import { createReadingBlockSchema } from '../../dto/catalog-block.dto';
import { ReadingBlockService } from '../reading-block.service';
import type { CatalogBlockRepository } from '../../repositories/catalog-block.repository';
import type { CatalogSourceRepository } from '../../repositories/catalog-source.repository';
import type { CatalogAuditService } from '../catalog-audit.service';

type Row = {
  id: string;
  domain: string;
  reason: string;
  reference: string | null;
  createdBy: string;
  createdAt: Date;
};

function build(existing: string[] = []) {
  const rows: Row[] = existing.map((domain, index) => ({
    id: `b${String(index)}`,
    domain,
    reason: 'r',
    reference: null,
    createdBy: 'u',
    createdAt: new Date(),
  }));
  const blocks = {
    list: vi.fn(() => Promise.resolve(rows)),
    findByDomain: vi.fn((domain: string) =>
      Promise.resolve(rows.find((row) => row.domain === domain) ?? null),
    ),
    findById: vi.fn((id: string) => Promise.resolve(rows.find((row) => row.id === id) ?? null)),
    create: vi.fn(
      (data: { domain: string; reason: string; reference: string | null; createdBy: string }) => {
        const row = { id: 'new', createdAt: new Date(), ...data };
        rows.push(row);
        return Promise.resolve(row);
      },
    ),
    delete: vi.fn((id: string) => {
      rows.splice(
        rows.findIndex((row) => row.id === id),
        1,
      );
      return Promise.resolve({});
    }),
    purgeCachedPages: vi.fn(() => Promise.resolve(3)),
  };
  const catalogue = [
    { id: 'c1', domain: 'example.com', enabled: true },
    { id: 'c2', domain: 'news.example.com', enabled: true },
    { id: 'c3', domain: 'badexample.com', enabled: true },
  ];
  const sources = {
    listDomains: vi.fn(() => Promise.resolve(catalogue.map((row) => row.domain))),
    findByDomain: vi.fn((domain: string) =>
      Promise.resolve(catalogue.find((row) => row.domain === domain) ?? null),
    ),
    update: vi.fn(() => Promise.resolve({})),
  };
  const audit = { record: vi.fn() };
  const service = new ReadingBlockService(
    blocks as unknown as CatalogBlockRepository,
    sources as unknown as CatalogSourceRepository,
    audit as unknown as CatalogAuditService,
  );
  return { service, blocks, sources, audit };
}

describe('ReadingBlockService', () => {
  afterEach(() => setAdminBlockedDomains([]));

  it('a blocked domain and every subdomain are refused by the shared domain policy, whatever list the caller passes', async () => {
    const { service } = build();
    await service.add({ domain: 'example.com', reason: 'removal request' }, 'admin1');
    for (const url of [
      'https://example.com/a',
      'https://news.example.com/b',
      'https://deep.news.example.com/',
    ]) {
      expect(evaluateDomainPolicy(url, [], []).outcome, url).toBe(DomainPolicyOutcome.BLOCKED);
    }
    expect(evaluateDomainPolicy('https://badexample.com/', [], []).outcome).toBe(
      DomainPolicyOutcome.ALLOWED,
    );
    expect(evaluateDomainPolicy('https://example.org/', [], []).outcome).toBe(
      DomainPolicyOutcome.ALLOWED,
    );
  });

  it('switches off catalogue rows on the domain only, drops cached pages and audits who did it', async () => {
    const { service, sources, blocks, audit } = build();
    await service.add(
      { domain: 'example.com', reason: 'removal request', reference: 'T-1' },
      'admin1',
    );
    expect(sources.update).toHaveBeenCalledTimes(2);
    expect(sources.update).toHaveBeenCalledWith('c1', { enabled: false, updatedBy: 'admin1' });
    expect(sources.update).not.toHaveBeenCalledWith('c3', expect.anything());
    expect(blocks.purgeCachedPages).toHaveBeenCalledWith('example.com');
    expect(audit.record).toHaveBeenCalledWith(
      'research.reading_block.add',
      'admin1',
      expect.any(String),
      expect.objectContaining({
        domain: 'example.com',
        catalogueRowsSwitchedOff: 2,
        cachedPagesDropped: 3,
      }),
    );
  });

  it('refuses a domain that is already blocked (409) and writes nothing', async () => {
    const { service, blocks } = build(['example.com']);
    await expect(
      service.add({ domain: 'example.com', reason: 'again' }, 'a'),
    ).rejects.toMatchObject({ status: 409 });
    expect(blocks.create).not.toHaveBeenCalled();
  });

  it('lifting a block opens the domain again and is audited; an unknown id is a 404', async () => {
    const { service, audit } = build(['example.com']);
    await service.refresh();
    expect(evaluateDomainPolicy('https://example.com/', [], []).outcome).toBe(
      DomainPolicyOutcome.BLOCKED,
    );
    await service.remove('b0', 'admin2');
    expect(evaluateDomainPolicy('https://example.com/', [], []).outcome).toBe(
      DomainPolicyOutcome.ALLOWED,
    );
    expect(audit.record).toHaveBeenCalledWith(
      'research.reading_block.remove',
      'admin2',
      expect.any(String),
      { domain: 'example.com' },
    );
    await expect(service.remove('nope', 'admin2')).rejects.toMatchObject({ status: 404 });
  });

  it('keeps the last list when the database fails: a blink never lifts a block', async () => {
    const { service, blocks } = build(['example.com']);
    await service.refresh();
    blocks.list.mockRejectedValueOnce(new Error('db down'));
    await service.refresh();
    expect(evaluateDomainPolicy('https://example.com/', [], []).outcome).toBe(
      DomainPolicyOutcome.BLOCKED,
    );
  });
});

describe('createReadingBlockSchema', () => {
  it('turns a pasted address into its bare domain', () => {
    expect(
      createReadingBlockSchema.parse({ domain: 'https://WWW.Example.com:8080/a?b#c', reason: 'x' })
        .domain,
    ).toBe('example.com');
  });

  it('refuses a missing reason, an address, a path, unknown keys and over-long text', () => {
    const bad: unknown[] = [
      { domain: 'example.com' },
      { domain: 'example.com', reason: '' },
      { domain: '127.0.0.1', reason: 'x' },
      { domain: 'localhost', reason: 'x' },
      { domain: 'example.com', reason: 'x', extra: 1 },
      { domain: 'example.com', reason: 'x'.repeat(201) },
      { domain: 'example.com', reason: 'x', reference: 'r'.repeat(201) },
    ];
    for (const body of bad) {
      expect(createReadingBlockSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});
