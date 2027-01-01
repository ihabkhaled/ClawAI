import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { SearchProviderStatus } from '../../../common/enums/search-provider-status.enum';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderCorrectionService } from './search-provider-correction.service';
import { SearchProviderTemplateRepository } from '../repositories/search-provider-template.repository';
import { SEEDED_PROVIDER_ROWS } from '../seeds/search-provider-row.seed';
import { SEEDED_PROVIDER_TEMPLATES } from '../seeds/search-provider-template.seed';
import { publicConfigFor, readTemplateConfig } from '../utilities/provider-from-template.utility';
import { isUniqueViolation } from '../utilities/provider-errors.utility';
import type { SearchProviderTemplateCreateInput } from '../../../generated/prisma';

/**
 * Seeds the vendor templates and one switched-off provider row per ready set-up (ADR-308). It only ever adds what is
 * missing, by slug for a template and by name for a row: a template an administrator changed is not overwritten, and a
 * row that exists (any row, any key, any setting) is never touched. A seeded row has no key and is OFF, so search asks
 * exactly the rows it asked before until an administrator pastes a key and switches rows on. After the seed it runs
 * the corrections table (`search-provider-corrections.ts`): the one safe way an older seed's mistake is fixed.
 */
@Injectable()
export class SearchProviderSeedService implements OnModuleInit {
  private readonly logger = new Logger(SearchProviderSeedService.name);

  constructor(
    private readonly templates: SearchProviderTemplateRepository,
    private readonly providers: SearchProviderRepository,
    @Optional() private readonly corrections?: SearchProviderCorrectionService,
  ) {}

  /** A seed that fails must never stop the service from starting. */
  async onModuleInit(): Promise<void> {
    try {
      await this.seed();
    } catch (error) {
      this.logger.warn(`search_provider.seed_failed ${describeErrorForLog(error)}`);
    }
  }

  async seed(): Promise<{ templates: number; rows: number }> {
    const added = { templates: await this.seedTemplates(), rows: await this.seedRows() };
    // Then the table of fixes for rows an older seed made (only those still holding the old value exactly).
    await this.corrections?.apply();
    return added;
  }

  private async seedTemplates(): Promise<number> {
    const existing = new Set(
      (await this.templates.findManyBySlugs(SEEDED_PROVIDER_TEMPLATES.map((t) => t.slug))).map(
        (row) => row.slug,
      ),
    );
    let added = 0;
    for (const seed of SEEDED_PROVIDER_TEMPLATES) {
      if (existing.has(seed.slug)) {
        continue;
      }
      added += await this.tolerateRace(async () => {
        await this.templates.create({
          slug: seed.slug,
          vendor: seed.vendor,
          label: seed.label,
          description: seed.description,
          kind: seed.kind as SearchProviderTemplateCreateInput['kind'],
          purpose: seed.purpose,
          baseUrl: seed.baseUrl,
          config: toInputJson(seed.config),
          platform: seed.platform ?? null,
          deepResearchOnly: seed.deepResearchOnly,
          costMicroUsdPerCall: seed.costMicroUsdPerCall,
          timeoutMs: seed.timeoutMs,
          defaultPriority: seed.defaultPriority,
          isSystem: true,
          sortOrder: seed.sortOrder,
        });
      });
    }
    return added;
  }

  private async seedRows(): Promise<number> {
    const names = SEEDED_PROVIDER_ROWS.map((row) => row.name);
    const taken = new Set((await this.providers.findManyByNames(names)).map((row) => row.name));
    const missing = SEEDED_PROVIDER_ROWS.filter((row) => !taken.has(row.name));
    if (missing.length === 0) {
      return 0;
    }
    const templates = new Map(
      (
        await this.templates.findManyBySlugs([...new Set(missing.map((row) => row.templateSlug))])
      ).map((row) => [row.slug, row]),
    );
    let added = 0;
    for (const seed of missing) {
      const template = templates.get(seed.templateSlug);
      const config = template === undefined ? null : readTemplateConfig(template);
      const publicConfig =
        config === null ? null : publicConfigFor(config, seed.engineId, undefined);
      if (template === undefined || publicConfig === null) {
        continue;
      }
      added += await this.tolerateRace(async () => {
        await this.providers.create({
          kind: template.kind,
          name: seed.name,
          description: seed.description,
          baseUrl: template.baseUrl,
          encryptedSecret: null,
          secretVersion: 0,
          enabled: false,
          status: SearchProviderStatus.DISABLED,
          priority: template.defaultPriority,
          publicConfig: toInputJson(publicConfig),
          allowlistDomains: [],
          blocklistDomains: [],
          timeoutMs: template.timeoutMs,
          purpose: template.purpose,
          vendor: template.vendor,
          deepResearchOnly: template.deepResearchOnly,
          costMicroUsdPerCall: template.costMicroUsdPerCall,
          templateId: template.id,
        });
      });
    }
    return added;
  }

  /** Another replica seeding at the same moment is not an error: 1 when this call inserted, 0 when it lost the race. */
  private async tolerateRace(insert: () => Promise<void>): Promise<number> {
    try {
      await insert();
      return 1;
    } catch (error) {
      if (isUniqueViolation(error)) {
        return 0;
      }
      throw error;
    }
  }
}
