import { HttpStatus, Injectable } from '@nestjs/common';

import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { PlatformContentScanClient } from '../../platform-content/clients/platform-content-scan.client';

import {
  CATALOG_IMPORT_SCAN_FILENAME,
  CATALOG_IMPORT_SCAN_MAX_BYTES,
  CATALOG_IMPORT_SCAN_MIME_TYPE,
  CATALOG_IMPORT_SCAN_TIMEOUT_MS,
  CATALOG_IMPORT_URL_MAX_LENGTH,
} from '../constants/catalog.constants';
import { CatalogAuditAction } from '../enums/catalog-audit-action.enum';
import { CatalogProbeRepository } from '../repositories/catalog-probe.repository';
import { CatalogSourceRepository } from '../repositories/catalog-source.repository';
import { isReadVerdict } from '../utilities/catalog-verdict.utility';
import { CatalogAuditService } from './catalog-audit.service';
import type { ImportCatalogProbesDto } from '../dto/catalog-import.dto';
import type { CatalogImportSummary } from '../types/catalog.types';

/**
 * Takes the probe tool's results (already JSON, sent by `scripts/qa/deep-research-catalog-import.mjs` with an admin
 * token) and updates each known source's verdict, route, feed and counters, with one probe row per URL and method.
 * A domain the catalogue does not know is reported, never created. Only public facts are stored (status, sizes,
 * a short reason): no page text.
 */
@Injectable()
export class CatalogImportService {
  constructor(
    private readonly sources: CatalogSourceRepository,
    private readonly probes: CatalogProbeRepository,
    private readonly audit: CatalogAuditService,
    private readonly scanner: PlatformContentScanClient,
  ) {}

  /**
   * Rule 73: the imported content is cleared by file-service's scan before the first read of its fields. A body the
   * scanner calls not clean is refused (422); no verdict (scanner down, unsure) is refused too (503). Nothing is stored
   * or logged from the content.
   */
  private async assertClean(dto: ImportCatalogProbesDto): Promise<void> {
    // invariant(security): the scanner sees exactly the bytes that would be stored, so `dryRun` is dropped from them.
    const { dryRun: _preview, ...stored } = dto;
    const bytes = Buffer.from(JSON.stringify(stored), 'utf8');
    if (bytes.length > CATALOG_IMPORT_SCAN_MAX_BYTES) {
      throw new BusinessException(
        'research.catalog.import_too_large',
        ResearchErrorCode.UPLOAD_REJECTED,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
    const verdict = await this.scanner.scan({
      bytes,
      filename: CATALOG_IMPORT_SCAN_FILENAME,
      mimeType: CATALOG_IMPORT_SCAN_MIME_TYPE,
      signal: AbortSignal.timeout(CATALOG_IMPORT_SCAN_TIMEOUT_MS),
    });
    if (verdict.clean) {
      return;
    }
    const unavailable =
      verdict.reason === 'scanner unavailable' || /HTTP 5\d\d/u.test(verdict.reason);
    throw new BusinessException(
      unavailable
        ? 'research.catalog.import_scanner_unavailable'
        : 'research.catalog.import_rejected',
      unavailable ? ResearchErrorCode.ANTIVIRUS_UNAVAILABLE : ResearchErrorCode.UPLOAD_REJECTED,
      unavailable ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  async importProbes(dto: ImportCatalogProbesDto, actorId: string): Promise<CatalogImportSummary> {
    await this.assertClean(dto);
    const known = new Map(
      (await this.sources.findManyByDomains(dto.sites.map((site) => site.domain))).map((row) => [
        row.domain,
        row,
      ]),
    );
    const unknownDomains: string[] = [];
    const dryRun = dto.dryRun === true;
    let updated = 0;
    for (const site of dto.sites) {
      const source = known.get(site.domain);
      if (source === undefined) {
        unknownDomains.push(site.domain);
        continue;
      }
      if (dryRun) {
        updated += 1;
        continue;
      }
      await this.storeSite(site, source.id, dto);
      updated += 1;
    }
    if (dryRun) {
      return {
        received: dto.sites.length,
        updated,
        unknownDomains,
        rejected: unknownDomains.length,
        dryRun: true,
      };
    }
    this.audit.record(CatalogAuditAction.IMPORT, actorId, 'Catalogue probe results imported', {
      runId: dto.runId,
      vantage: dto.vantage,
      received: dto.sites.length,
      updated,
    });
    return { received: dto.sites.length, updated, unknownDomains, rejected: unknownDomains.length };
  }

  private async storeSite(
    site: ImportCatalogProbesDto['sites'][number],
    sourceId: string,
    dto: ImportCatalogProbesDto,
  ): Promise<void> {
    await this.probes.createMany(
      site.probes.map((probe) => ({
        sourceId,
        runId: dto.runId,
        url: probe.url.slice(0, CATALOG_IMPORT_URL_MAX_LENGTH),
        method: probe.method,
        vantage: dto.vantage,
        verdict: probe.verdict,
        httpStatus: probe.httpStatus ?? null,
        textChars: probe.textChars ?? null,
        latencyMs: probe.latencyMs ?? null,
        reason: probe.reason ?? null,
      })),
    );
    await this.sources.recordProbe(sourceId, {
      verdict: site.verdict,
      route: site.route ?? null,
      feedUrl: site.feedUrl ?? null,
      success: isReadVerdict(site.verdict),
      at: site.probedAt === undefined ? new Date() : new Date(site.probedAt),
    });
  }
}
