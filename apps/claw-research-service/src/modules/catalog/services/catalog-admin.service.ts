import { HttpStatus, Injectable } from '@nestjs/common';
import type { PaginatedResult } from '@claw/shared-types';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { type ResearchCatalogSource, ResearchOwnershipLabel } from '../../../generated/prisma';
import { CatalogAuditAction } from '../enums/catalog-audit-action.enum';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { catalogHomeUrl } from '../utilities/catalog-domain.utility';
import { changedFieldNames, filterOfListQuery } from '../utilities/catalog-filter.utility';
import { toSourceView } from '../utilities/catalog-view.utility';
import { CatalogAuditService } from './catalog-audit.service';
import type { CatalogListQueryDto } from '../dto/catalog-list-query.dto';
import type { CreateCatalogSourceDto, UpdateCatalogSourceDto } from '../dto/catalog-source.dto';
import type { CatalogSourceView } from '../types/catalog.types';

/** Admin CRUD of the source catalogue. Every change is audited; a seeded row is disabled, never deleted. */
@Injectable()
export class CatalogAdminService {
  constructor(
    private readonly sources: CatalogSourceRepository,
    private readonly audit: CatalogAuditService,
  ) {}

  async list(query: CatalogListQueryDto): Promise<PaginatedResult<CatalogSourceView>> {
    const { rows, total } = await this.sources.page(
      filterOfListQuery(query),
      (query.page - 1) * query.limit,
      query.limit,
    );
    return {
      data: rows.map(toSourceView),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getById(id: string): Promise<CatalogSourceView> {
    return toSourceView(await this.loadOrThrow(id));
  }

  async create(dto: CreateCatalogSourceDto, actorId: string): Promise<CatalogSourceView> {
    if ((await this.sources.findByDomain(dto.domain)) !== null) {
      throw new BusinessException(
        'research.catalog.domain_taken',
        ResearchErrorCode.NAME_TAKEN,
        HttpStatus.CONFLICT,
        { domain: dto.domain },
      );
    }
    this.assertLabelHasSource(dto.ownershipLabel, dto.ownershipSource ?? null);
    const row = await this.sources.create({
      domain: dto.domain,
      name: dto.name ?? dto.domain,
      homeUrl: catalogHomeUrl(dto.domain),
      sourceType: dto.sourceType,
      countries: dto.countries,
      languages: dto.languages,
      ownershipLabel: dto.ownershipLabel,
      ownershipSource: dto.ownershipSource ?? null,
      feedUrl: dto.feedUrl ?? null,
      enabled: dto.enabled,
      isSystem: false,
      updatedBy: actorId,
    });
    this.audit.record(CatalogAuditAction.CREATE, actorId, 'Catalogue source added', {
      domain: row.domain,
    });
    return toSourceView(row);
  }

  async update(
    id: string,
    dto: UpdateCatalogSourceDto,
    actorId: string,
  ): Promise<CatalogSourceView> {
    const existing = await this.loadOrThrow(id);
    this.assertLabelHasSource(
      dto.ownershipLabel ?? existing.ownershipLabel,
      dto.ownershipSource === undefined ? existing.ownershipSource : dto.ownershipSource,
    );
    const row = await this.sources.update(id, { ...dto, updatedBy: actorId });
    this.audit.record(CatalogAuditAction.UPDATE, actorId, 'Catalogue source edited', {
      domain: row.domain,
      fields: changedFieldNames(dto),
    });
    return toSourceView(row);
  }

  /** A seeded row is switched off (a deleted one would come back at the next boot); an admin's own row is deleted. */
  async remove(id: string, actorId: string): Promise<CatalogSourceView | null> {
    const existing = await this.loadOrThrow(id);
    if (existing.isSystem) {
      const row = await this.sources.update(id, { enabled: false, updatedBy: actorId });
      this.audit.record(
        CatalogAuditAction.DISABLE,
        actorId,
        'Seeded catalogue source switched off',
        {
          domain: row.domain,
        },
      );
      return toSourceView(row);
    }
    await this.sources.delete(id);
    this.audit.record(CatalogAuditAction.DELETE, actorId, 'Catalogue source deleted', {
      domain: existing.domain,
    });
    return null;
  }

  async loadOrThrow(id: string): Promise<ResearchCatalogSource> {
    const row = await this.sources.findById(id);
    if (row === null) {
      throw new EntityNotFoundException('ResearchCatalogSource', id);
    }
    return row;
  }

  private assertLabelHasSource(label: ResearchOwnershipLabel, source: string | null): void {
    if (
      label !== ResearchOwnershipLabel.UNKNOWN &&
      (source === null || source.trim().length === 0)
    ) {
      throw new BusinessException(
        'research.catalog.label_needs_source',
        ResearchErrorCode.CONFIG_INVALID,
        HttpStatus.BAD_REQUEST,
        { field: 'ownershipSource' },
      );
    }
  }
}
