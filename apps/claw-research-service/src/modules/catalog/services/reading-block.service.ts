import {
  HttpStatus,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { describeErrorForLog } from '../../../common/utilities/describe-fetch-failure.utility';
import { setAdminBlockedDomains } from '../../fetch/utilities/reading-block-registry.utility';
import { CATALOG_BLOCK_MAX_ROWS, CATALOG_BLOCK_REFRESH_MS } from '../constants/catalog.constants';
import type { CreateReadingBlockDto } from '../dto/catalog-block.dto';
import { CatalogAuditAction } from '../enums/catalog-audit-action.enum';
import { CatalogBlockRepository } from '../repositories/catalog-block.repository';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { hostIsOnDomain } from '../utilities/catalog-domain.utility';
import { toBlockView } from '../utilities/catalog-view.utility';
import { CatalogAuditService } from './catalog-audit.service';
import type { CatalogBlockView } from '../types/catalog.types';

/**
 * The admin block list: a domain here, with every subdomain, is refused by every reader in every container (the web
 * fetch chain, media downloads, search results), at once on the container where it is added and within
 * `CATALOG_BLOCK_REFRESH_MS` on the others. Adding one also switches off the catalogue rows on that domain, never
 * deleting them, and drops the cached page text of it. Every add and remove is audited. Removing a block does not
 * switch the catalogue rows back on: that is a choice to make per row.
 */
@Injectable()
export class ReadingBlockService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReadingBlockService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly blocks: CatalogBlockRepository,
    private readonly sources: CatalogSourceRepository,
    private readonly audit: CatalogAuditService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), CATALOG_BLOCK_REFRESH_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Loads the list into this process. A database error keeps the last list: a blink never lifts a block. */
  async refresh(): Promise<void> {
    try {
      const rows = await this.blocks.list(CATALOG_BLOCK_MAX_ROWS);
      setAdminBlockedDomains(rows.map((row) => row.domain));
    } catch (error) {
      this.logger.warn(`research.reading_block refresh failed: ${describeErrorForLog(error)}`);
    }
  }

  async list(): Promise<CatalogBlockView[]> {
    return (await this.blocks.list(CATALOG_BLOCK_MAX_ROWS)).map(toBlockView);
  }

  async add(dto: CreateReadingBlockDto, actorId: string): Promise<CatalogBlockView> {
    if ((await this.blocks.findByDomain(dto.domain)) !== null) {
      throw new BusinessException(
        'research.reading_block.exists',
        ResearchErrorCode.NAME_TAKEN,
        HttpStatus.CONFLICT,
        { domain: dto.domain },
      );
    }
    const row = await this.blocks.create({
      domain: dto.domain,
      reason: dto.reason,
      reference: dto.reference ?? null,
      createdBy: actorId,
    });
    await this.refresh();
    const switchedOff = await this.switchOffCatalogueRows(dto.domain, actorId);
    const cachedPagesDropped = await this.blocks.purgeCachedPages(dto.domain);
    this.audit.record(
      CatalogAuditAction.READING_BLOCK_ADD,
      actorId,
      'Domain blocked from all reading',
      {
        domain: dto.domain,
        catalogueRowsSwitchedOff: switchedOff,
        cachedPagesDropped,
      },
    );
    return toBlockView(row);
  }

  async remove(id: string, actorId: string): Promise<void> {
    const row = await this.blocks.findById(id);
    if (row === null) {
      throw new EntityNotFoundException('ReadingBlock', id);
    }
    await this.blocks.delete(id);
    await this.refresh();
    this.audit.record(CatalogAuditAction.READING_BLOCK_REMOVE, actorId, 'Reading block lifted', {
      domain: row.domain,
    });
  }

  private async switchOffCatalogueRows(domain: string, actorId: string): Promise<number> {
    const onDomain = (await this.sources.listDomains()).filter((candidate) =>
      hostIsOnDomain(candidate, domain),
    );
    let count = 0;
    for (const candidate of onDomain) {
      const source = await this.sources.findByDomain(candidate);
      if (source?.enabled === true) {
        await this.sources.update(source.id, { enabled: false, updatedBy: actorId });
        count += 1;
      }
    }
    return count;
  }
}
