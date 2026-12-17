import { Injectable } from '@nestjs/common';

import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderTemplateRepository } from '../repositories/search-provider-template.repository';
import { isUniqueViolation, nameTaken } from '../utilities/provider-errors.utility';
import { providerFromTemplate } from '../utilities/provider-from-template-input.utility';
import { sanitizeProvider } from '../utilities/provider-sanitizer.utility';
import { templateView } from '../utilities/provider-from-template.utility';
import { SearchProviderAuditService } from './search-provider-audit.service';
import type { CreateProviderFromTemplateDto } from '../dto/search-provider-template.dto';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';
import type { SearchProviderTemplateView } from '../types/search-provider-template.types';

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
}
