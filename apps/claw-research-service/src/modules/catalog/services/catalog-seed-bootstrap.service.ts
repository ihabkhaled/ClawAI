import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { CATALOG_SEED_INSERT_BATCH } from '../constants/catalog.constants';
import { CATALOG_SEED_LINES } from '../constants/catalog-seed.constants';
import { CatalogAuditAction } from '../enums/catalog-audit-action.enum';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { catalogHomeUrl } from '../utilities/catalog-domain.utility';
import { parseCatalogSeedLines } from '../utilities/catalog-seed-parser.utility';
import { CatalogAuditService } from './catalog-audit.service';
import type { CatalogSeedRow } from '../types/catalog.types';

/**
 * Idempotent seeder of the source catalogue. A domain that is missing is inserted (type, countries, languages, no
 * verdict, ownership UNKNOWN); a domain that exists is never touched, so an administrator's edit survives every boot
 * and deploy, and the second run inserts nothing. A seed failure is logged and never stops the service from starting.
 */
@Injectable()
export class CatalogSeedBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(CatalogSeedBootstrapService.name);

  constructor(
    private readonly sources: CatalogSourceRepository,
    private readonly audit: CatalogAuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.seed(parseCatalogSeedLines(CATALOG_SEED_LINES));
    } catch (error) {
      this.logger.warn(`research.catalog.seed_failed: ${describeErrorForLog(error)}`);
    }
  }

  /** Inserts the rows whose domain is missing; returns how many were created. */
  async seed(rows: readonly CatalogSeedRow[]): Promise<number> {
    const existing = new Set(await this.sources.listDomains());
    const missing = rows.filter((row) => !existing.has(row.domain));
    let created = 0;
    for (let at = 0; at < missing.length; at += CATALOG_SEED_INSERT_BATCH) {
      created += await this.sources.createMissing(
        missing.slice(at, at + CATALOG_SEED_INSERT_BATCH).map((row) => ({
          domain: row.domain,
          name: row.domain,
          homeUrl: catalogHomeUrl(row.domain),
          sourceType: row.sourceType,
          countries: row.countries,
          languages: row.languages,
          isSystem: true,
        })),
      );
    }
    if (created > 0) {
      this.logger.log(
        `research.catalog.seeded created=${String(created)} of=${String(rows.length)}`,
      );
      this.audit.record(CatalogAuditAction.SEED, null, 'Source catalogue seeded', { created });
    }
    return created;
  }
}
