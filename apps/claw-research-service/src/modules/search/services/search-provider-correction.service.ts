import { Injectable, Logger } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import type { JsonValue } from '../../../common/types/json.types';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { PROVIDER_CORRECTIONS } from '../seeds/search-provider-corrections';
import { correctedRow } from '../utilities/provider-correction.utility';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderTemplateRepository } from '../repositories/search-provider-template.repository';

/**
 * Applies the corrections table to the vendor rows production already holds, after the seed (see
 * `search-provider-corrections.ts` for the rule). It touches only a row made from a named template whose fields
 * still hold the old seeded value exactly, so an edited row, a hand-made row, an archived row and the old
 * providers are never changed. Every other column (key, switch, priority, status) is left as it is.
 * A failure is logged and never stops the service from starting; the next start tries again.
 */
@Injectable()
export class SearchProviderCorrectionService {
  private readonly logger = new Logger(SearchProviderCorrectionService.name);

  constructor(
    private readonly providers: SearchProviderRepository,
    private readonly templates: SearchProviderTemplateRepository,
  ) {}

  /** The number of rows corrected. */
  async apply(): Promise<number> {
    try {
      return await this.applyAll();
    } catch (error) {
      this.logger.warn(`search_provider.correction_failed ${describeErrorForLog(error)}`);
      return 0;
    }
  }

  private async applyAll(): Promise<number> {
    const slugs = [...new Set(PROVIDER_CORRECTIONS.map((c) => c.templateSlug))];
    let corrected = await this.applyToTemplates(slugs);
    const rows = await this.providers.findTemplateMadeBySlugs(slugs);
    for (const correction of PROVIDER_CORRECTIONS) {
      for (const row of rows) {
        if (row.template?.slug !== correction.templateSlug) {
          continue;
        }
        const next = correctedRow(row, correction);
        if (next === null) {
          continue;
        }
        await this.providers.update(row.id, {
          publicConfig: toInputJson(next.publicConfig),
          timeoutMs: next.timeoutMs,
        });
        // Later corrections of the same row must see what this one wrote.
        row.publicConfig = next.publicConfig as JsonValue;
        row.timeoutMs = next.timeoutMs;
        corrected += 1;
        this.logger.log(`search_provider.corrected ${correction.id} row=${row.name}`);
      }
    }
    return corrected;
  }

  /**
   * The stored system templates, under the same rule: only a template the seed made (`isSystem`) whose fields all
   * still equal the old value exactly. An admin-edited template is left alone, so a new row made from a corrected
   * template (or a Duplicate with an engine choice) is right.
   */
  private async applyToTemplates(slugs: string[]): Promise<number> {
    let corrected = 0;
    for (const template of await this.templates.findManyBySlugs(slugs)) {
      const config = template.config as Record<string, unknown> | null;
      for (const correction of PROVIDER_CORRECTIONS) {
        if (!template.isSystem || template.slug !== correction.templateSlug || config === null) {
          continue;
        }
        const next = correctedRow(
          { publicConfig: config['publicConfig'], timeoutMs: template.timeoutMs },
          correction,
        );
        if (next === null) {
          continue;
        }
        const nextConfig = { ...config, publicConfig: next.publicConfig };
        await this.templates.update(template.id, {
          config: toInputJson(nextConfig),
          timeoutMs: next.timeoutMs,
        });
        template.config = nextConfig as JsonValue;
        template.timeoutMs = next.timeoutMs;
        corrected += 1;
        this.logger.log(
          `search_provider.template_corrected ${correction.id} slug=${template.slug}`,
        );
      }
    }
    return corrected;
  }
}
