import { Logger } from '@nestjs/common';
import { type Mock, type MockInstance, vi } from 'vitest';

import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { SearchProviderRepository } from '../../../repositories/search-provider.repository';
import { SearchProviderTemplateRepository } from '../../../repositories/search-provider-template.repository';
import { SearchProviderAuditService } from '../../search-provider-audit.service';
import { SearchProviderCreditService } from '../../search-provider-credit.service';
import { SearchProviderLifecycleService } from '../../search-provider-lifecycle.service';
import { SearchProviderSeedService } from '../../search-provider-seed.service';
import { SearchProviderTemplateService } from '../../search-provider-template.service';
import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { type FakeSearchPrisma, fakeSearchPrisma, TEST_ENCRYPTION_KEY } from './fake-search-prisma';

/** A key that is not shaped like any real one. */
export const FAKE_KEY = 'fake-credential-1';

/** Everything the template, seed and lifecycle services need, on one in-memory database. */
export type Harness = {
  prisma: FakeSearchPrisma;
  providers: SearchProviderRepository;
  templates: SearchProviderTemplateRepository;
  audit: SearchProviderAuditService;
  auditRecord: MockInstance<SearchProviderAuditService['record']>;
  health: { reset: Mock };
  seed: SearchProviderSeedService;
  templateService: SearchProviderTemplateService;
  lifecycle: SearchProviderLifecycleService;
  credit: SearchProviderCreditService;
  /** What was sent to the broker (the administrator notices). */
  published: Mock;
};

export function searchProviderHarness(): Harness {
  process.env['ENCRYPTION_KEY'] = TEST_ENCRYPTION_KEY;
  Logger.overrideLogger(false);
  const prisma = fakeSearchPrisma();
  const database: PrismaService = prismaDouble(prisma);
  const providers = new SearchProviderRepository(database);
  const templates = new SearchProviderTemplateRepository(database);
  const audit = new SearchProviderAuditService();
  const auditRecord = vi.spyOn(audit, 'record');
  const health = { reset: vi.fn() };
  const published = vi.fn().mockResolvedValue(undefined);
  return {
    prisma,
    providers,
    templates,
    audit,
    auditRecord,
    health,
    seed: new SearchProviderSeedService(templates, providers),
    templateService: new SearchProviderTemplateService(templates, providers, audit),
    lifecycle: new SearchProviderLifecycleService(providers, templates, audit, health as never),
    credit: new SearchProviderCreditService(providers, audit, {
      publishConfirmed: published,
    } as never),
    published,
  };
}
