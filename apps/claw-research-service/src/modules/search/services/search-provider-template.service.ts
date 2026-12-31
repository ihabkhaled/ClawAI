import { Injectable } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderTemplateRepository } from '../repositories/search-provider-template.repository';
import {
  genericBaseUrlError,
  genericProviderConfigError,
  secretShapedMessage,
} from '../utilities/generic-http-config.utility';
import { configInvalid, isUniqueViolation, nameTaken } from '../utilities/provider-errors.utility';
import {
  publicConfigFor,
  readTemplateConfig,
  templateView,
} from '../utilities/provider-from-template.utility';
import { providerFromTemplate } from '../utilities/provider-from-template-input.utility';
import { sanitizeProvider } from '../utilities/provider-sanitizer.utility';
import { findSecretShapedEntry } from '../utilities/generic-http-secret-shape.utility';
import { SearchProviderAuditService } from './search-provider-audit.service';
import type {
  CreateProviderFromTemplateDto,
  UpdateProviderTemplateDto,
} from '../dto/search-provider-template.dto';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';
import type {
  SearchProviderTemplateDetail,
  SearchProviderTemplateView,
  TemplateConfig,
} from '../types/search-provider-template.types';
import type { SearchProviderTemplate } from '../../../generated/prisma';

@Injectable()
export class SearchProviderTemplateService {
  constructor(
    private readonly templates: SearchProviderTemplateRepository,
    private readonly providers: SearchProviderRepository,
    private readonly audit: SearchProviderAuditService,
  ) {}

  async list(): Promise<SearchProviderTemplateView[]> {
    const rows = await this.templates.list();
    return rows.flatMap((row) => templateView(row) ?? []);
  }

  /** A provider made from a template. The key is encrypted on the way in and is in no reply, log or audit line. */
  async createProvider(
    dto: CreateProviderFromTemplateDto,
    actorId: string,
  ): Promise<SanitizedSearchProvider> {
    const template = await this.templates.findById(dto.templateId);
    if (template === null) {
      throw new EntityNotFoundException('SearchProviderTemplate', dto.templateId);
    }
    if (!template.enabled) {
      throw configInvalid('This template is switched off. Switch it on to add a provider from it.');
    }
    const data = providerFromTemplate(template, dto);
    if ((await this.providers.findByName(dto.name)) !== null) {
      throw nameTaken(dto.name);
    }
    try {
      const created = await this.providers.create(data);
      this.audit.record(SearchProviderAuditEvent.CREATED, actorId, {
        providerId: created.id,
        providerName: created.name,
        vendor: template.vendor,
        templateSlug: template.slug,
      });
      return sanitizeProvider(created);
    } catch (error) {
      throw isUniqueViolation(error) ? nameTaken(dto.name) : error;
    }
  }

  /** One template with its config, for the edit dialog (admin only; the config holds no key). */
  async detail(id: string): Promise<SearchProviderTemplateDetail> {
    const row = await this.load(id);
    const view = templateView(row);
    const config = readTemplateConfig(row);
    if (view === null || config === null) {
      throw configInvalid('This template is not readable. Replace its config to fix it.');
    }
    return { ...view, config, deepResearchOnly: row.deepResearchOnly };
  }

  /**
   * An administrator's edit of a template (including switching it off or on). A system template can be edited too; the seed
   * never overwrites it. The new base URL must be a public https address and the config must hold no key-shaped value and,
   * for a custom-HTTP template that is not blank, a readable mapping (also once each engine's overlay is merged in).
   */
  async update(
    id: string,
    dto: UpdateProviderTemplateDto,
    actorId: string,
  ): Promise<SearchProviderTemplateView> {
    const row = await this.load(id);
    this.assertAllowed(row, dto);
    const updated = await this.templates.update(id, {
      label: dto.label,
      description: dto.description,
      baseUrl: dto.baseUrl,
      timeoutMs: dto.timeoutMs,
      defaultPriority: dto.defaultPriority,
      costMicroUsdPerCall: dto.costMicroUsdPerCall,
      deepResearchOnly: dto.deepResearchOnly,
      enabled: dto.enabled,
      config: toInputJson(dto.config),
    });
    this.audit.record(SearchProviderAuditEvent.TEMPLATE_UPDATED, actorId, {
      templateSlug: updated.slug,
      vendor: updated.vendor,
    });
    return templateView(updated) ?? this.unreadable();
  }

  private assertAllowed(row: SearchProviderTemplate, dto: UpdateProviderTemplateDto): void {
    if (dto.baseUrl !== undefined) {
      const problem = genericBaseUrlError(dto.baseUrl);
      if (problem !== null) {
        throw configInvalid(problem);
      }
    }
    if (dto.config !== undefined) {
      this.assertConfigAllowed(row, dto.config);
    }
  }

  /** No key-shaped value anywhere; and for a custom-HTTP template that is not blank, a readable mapping, also once each engine is merged in. */
  private assertConfigAllowed(row: SearchProviderTemplate, config: TemplateConfig): void {
    const keyLikePath = findSecretShapedEntry(config);
    if (keyLikePath !== null) {
      throw configInvalid(secretShapedMessage(keyLikePath.length === 0 ? 'config' : keyLikePath));
    }
    if (row.kind !== 'GENERIC_HTTP' || config.blank === true) {
      return;
    }
    const shapes = [
      config.publicConfig,
      ...(config.engines ?? []).map((engine) => publicConfigFor(config, engine.id, undefined)),
    ];
    for (const shape of shapes) {
      const problem = genericProviderConfigError(true, undefined, shape ?? undefined);
      if (problem !== null) {
        throw configInvalid(problem);
      }
    }
  }

  private async load(id: string): Promise<SearchProviderTemplate> {
    const row = await this.templates.findById(id);
    if (row === null) {
      throw new EntityNotFoundException('SearchProviderTemplate', id);
    }
    return row;
  }

  private unreadable(): never {
    throw configInvalid('This template is not readable. Replace its config to fix it.');
  }
}
