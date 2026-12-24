import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import {
  AdminAuditAction,
  AdminAuditTarget,
  SYSTEM_ACTOR,
} from '../../../common/enums/admin-audit-action.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { McpTransport } from '../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { computeManifestHash } from '../../catalog/utilities/compute-manifest-hash.utility';
import { PLATFORM_SEEDS } from '../constants/platform-seeds';
import { UNVERIFIED_SERVER_URL } from '../constants/curated-seeds.constants';
import {
  CURATED_FIRST_VERSION,
  CURATED_PLACEHOLDER_DESCRIPTION,
  CURATED_PLACEHOLDER_TOOL,
} from '../constants/curation.constants';
import { CuratedManifestManager } from '../managers/curated-manifest.manager';
import { CuratedCatalogRepository } from '../repositories/curated-catalog.repository';
import { type CuratedSeedSummary } from '../types/curation.types';
import { type PlatformSeed } from '../types/platform-seed.types';
import {
  platformSeedAuth,
  platformSeedDescription,
  platformSeedNote,
} from '../utilities/platform-seed-auth.utility';
import { bumpPatchVersion } from '../utilities/bump-patch-version.utility';
import { AdminAuditService } from './admin-audit.service';

/**
 * Seeds the remote platforms (data in constants/platform-seeds) as disabled drafts, once. An entry an
 * admin has touched is never rewritten; the one exception is an untouched placeholder draft from the
 * older seed list, which gets the vendor's real address. Nothing here probes or publishes: a seed's
 * tools were never read, so publishing stays behind the probe. Soft-fails at boot.
 */
@Injectable()
export class PlatformSeederService implements OnModuleInit {
  private readonly logger = new Logger(PlatformSeederService.name);

  constructor(
    private readonly repository: CuratedCatalogRepository,
    private readonly manifests: CuratedManifestManager,
    private readonly audit: AdminAuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const summary = await this.seed();
      this.logger.log(
        `onModuleInit: platforms seeded created=${String(summary.created.length)} unchanged=${String(summary.unchanged.length)} skipped=${String(summary.skipped.length)}`,
      );
    } catch (error) {
      this.logger.error(`onModuleInit: platform seeding failed - ${(error as Error).message}`);
    }
  }

  async seed(): Promise<CuratedSeedSummary> {
    const summary: CuratedSeedSummary = { created: [], unchanged: [], skipped: [] };
    for (const seed of PLATFORM_SEEDS) {
      try {
        const created = await this.seedOne(seed);
        (created ? summary.created : summary.unchanged).push(seed.slug);
      } catch (error) {
        this.logger.error(`seed: ${seed.slug} skipped - ${(error as Error).message}`);
        summary.skipped.push(seed.slug);
      }
    }
    return summary;
  }

  private async seedOne(seed: PlatformSeed): Promise<boolean> {
    const existing = await this.repository.findBySlug(seed.slug);
    if (existing === null) {
      await this.create(seed);
      return true;
    }
    return this.upgradeUntouchedPlaceholder(seed, existing);
  }

  private manifestOf(
    seed: PlatformSeed,
    version: string,
  ): ReturnType<CuratedManifestManager['build']> {
    return this.manifests.build({
      slug: seed.slug,
      version,
      publisher: seed.name,
      category: seed.category,
      iconKey: seed.iconKey,
      translations: {
        en: {
          name: seed.name,
          summary: seed.summary,
          description: platformSeedDescription(seed),
        },
      },
      server: { url: seed.url, transport: McpTransport.STREAMABLE_HTTP },
      auth: platformSeedAuth(seed.signIn),
      tools: [
        {
          name: CURATED_PLACEHOLDER_TOOL,
          description: CURATED_PLACEHOLDER_DESCRIPTION,
          riskLevel: RiskLevel.WRITE,
        },
      ],
    });
  }

  private async create(seed: PlatformSeed): Promise<void> {
    const manifest = this.manifestOf(seed, CURATED_FIRST_VERSION);
    await this.repository.create(
      {
        slug: seed.slug,
        status: CatalogStatus.DRAFT,
        globallyEnabled: false,
        needsVerification: true,
        category: manifest.category,
        publisher: manifest.publisher,
        iconKey: manifest.iconKey,
        homepageUrl: null,
        translations: manifest.translations,
        allowedPlanSlugs: [],
        adminNotes: platformSeedNote(seed),
        manifest,
        manifestHash: computeManifestHash(manifest),
      },
      CURATED_FIRST_VERSION,
    );
    await this.audit.record(
      SYSTEM_ACTOR,
      AdminAuditAction.CATALOG_SEEDED,
      AdminAuditTarget.CATALOG_ENTRY,
      seed.slug,
      { platform: true, signIn: seed.signIn.kind },
    );
  }

  /** True when the entry was still the older seed's unverified placeholder and now has the vendor address. */
  private async upgradeUntouchedPlaceholder(
    seed: PlatformSeed,
    record: NonNullable<Awaited<ReturnType<CuratedCatalogRepository['findBySlug']>>>,
  ): Promise<boolean> {
    const untouched =
      record.deletedAt === null &&
      record.status === CatalogStatus.DRAFT &&
      record.needsVerification &&
      !record.globallyEnabled &&
      record.current !== null &&
      JSON.stringify(record.current.manifest).includes(UNVERIFIED_SERVER_URL);
    if (!untouched || record.current === null) return false;
    const version = bumpPatchVersion(record.current.version, CURATED_FIRST_VERSION);
    const manifest = this.manifestOf(seed, version);
    await this.repository.update(
      record.id,
      {
        status: CatalogStatus.DRAFT,
        needsVerification: true,
        category: manifest.category,
        publisher: manifest.publisher,
        iconKey: manifest.iconKey,
        homepageUrl: null,
        translations: manifest.translations,
        allowedPlanSlugs: record.allowedPlanSlugs,
        adminNotes: platformSeedNote(seed),
      },
      {
        version,
        manifest,
        manifestHash: computeManifestHash(manifest),
        disabledTools: [],
      },
    );
    await this.audit.record(
      SYSTEM_ACTOR,
      AdminAuditAction.CATALOG_SEEDED,
      AdminAuditTarget.CATALOG_ENTRY,
      seed.slug,
      { platform: true, upgraded: true, signIn: seed.signIn.kind },
    );
    return true;
  }
}
