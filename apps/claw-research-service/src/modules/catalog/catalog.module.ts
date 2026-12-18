import { Module } from '@nestjs/common';

import { FetchModule } from '../fetch/fetch.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { PlatformContentModule } from '../platform-content/platform-content.module';
import { CatalogAdminController } from './controllers/catalog-admin.controller';
import { CatalogProbeRunController } from './controllers/catalog-probe-run.controller';
import { ReadingBlockController } from './controllers/reading-block.controller';
import { CatalogInternalController } from './controllers/catalog-internal.controller';
import { CatalogReaderManager } from './managers/catalog-reader.manager';
import { CatalogBlockRepository } from './repositories/catalog-block.repository';
import { CatalogProbeRunRepository } from './repositories/catalog-probe-run.repository';
import { CatalogProbeRepository } from './repositories/catalog-probe.repository';
import { CatalogSourceRepository } from './repositories/catalog-source.repository';
import { CatalogAdminService } from './services/catalog-admin.service';
import { CatalogAuditService } from './services/catalog-audit.service';
import { CatalogFetcherService } from './services/catalog-fetcher.service';
import { CatalogImportService } from './services/catalog-import.service';
import { CatalogProbeRunService } from './services/catalog-probe-run.service';
import { CatalogProbeService } from './services/catalog-probe.service';
import { CatalogQueryService } from './services/catalog-query.service';
import { CatalogSeedBootstrapService } from './services/catalog-seed-bootstrap.service';
import { ReadingBlockService } from './services/reading-block.service';
import { CatalogSettingsService } from './services/catalog-settings.service';

/**
 * The source catalogue (Deep research, ADR-307): the seeded list of sites per country, the protocol readers, the admin
 * routes and the internal query other slices call. Exports `CatalogQueryService` for in-process callers.
 */
@Module({
  imports: [FetchModule, TunableSettingsModule, PlatformContentModule],
  controllers: [
    CatalogAdminController,
    CatalogProbeRunController,
    ReadingBlockController,
    CatalogInternalController,
  ],
  providers: [
    CatalogSourceRepository,
    CatalogProbeRepository,
    CatalogProbeRunRepository,
    CatalogBlockRepository,
    CatalogReaderManager,
    CatalogFetcherService,
    CatalogSettingsService,
    CatalogAuditService,
    CatalogAdminService,
    CatalogProbeService,
    CatalogProbeRunService,
    ReadingBlockService,
    CatalogImportService,
    CatalogQueryService,
    CatalogSeedBootstrapService,
  ],
  exports: [CatalogQueryService, CatalogProbeRunService],
})
export class CatalogModule {}
