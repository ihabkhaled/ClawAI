import { Injectable } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { SearchProviderStatus } from '../../../common/enums/search-provider-status.enum';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { encryptString } from '../../../common/utilities/crypto.utility';
import { SEARCH_PROVIDER_ROW_SEEDS } from '../seeds/search-provider-row.seed';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { SearchProviderTemplateRepository } from '../repositories/search-provider-template.repository';
import { isAskableProvider } from '../utilities/provider-askable.utility';
import { hostnameOf } from '../utilities/provider-host.utility';
import { publicConfigFor, readTemplateConfig } from '../utilities/provider-from-template.utility';
import { sanitizeProvider } from '../utilities/provider-sanitizer.utility';
import { SearchProviderAuditService } from './search-provider-audit.service';
import { SearchProviderHealthService } from './search-provider-health.service';
import { configInvalid, isUniqueViolation, nameTaken } from '../utilities/provider-errors.utility';
import type { DuplicateProviderDto, VendorKeyDto } from '../dto/search-provider-template.dto';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';
import type {
  ArchiveResult,
  ProviderUsage,
  VendorKeyResult,
} from '../types/search-provider-admin.types';
import type {
  SearchProvider,
  SearchProviderCreateInput,
  SearchProviderUpdateInput,
} from '../../../generated/prisma';

const DEFAULT_ON_NAMES: ReadonlySet<string> = new Set(
  SEARCH_PROVIDER_ROW_SEEDS.filter((row) => row.defaultOn).map((row) => row.name),
);

/** Duplicate, vendor key, archive and clear out-of-credit. Every one is admin only and audited, and none puts a key in a reply. */
@Injectable()
export class SearchProviderLifecycleService {
  constructor(
    private readonly providers: SearchProviderRepository,
    private readonly templates: SearchProviderTemplateRepository,
    private readonly audit: SearchProviderAuditService,
    private readonly health: SearchProviderHealthService,
  ) {}

  /** A copy of a row. The encrypted key is copied on the server and never travels to the browser. */
  async duplicate(
    id: string,
    dto: DuplicateProviderDto,
    actorId: string,
  ): Promise<SanitizedSearchProvider> {
    const source = await this.loadActive(id);
    if ((await this.providers.findByName(dto.name)) !== null) {
      throw nameTaken(dto.name);
    }
    const publicConfig = await this.duplicateConfig(source, dto.engineId);
    const hasKey = source.encryptedSecret !== null;
    const data: SearchProviderCreateInput = {
      kind: source.kind,
      name: dto.name,
      description: source.description,
      baseUrl: source.baseUrl,
      encryptedSecret: source.encryptedSecret,
      secretVersion: hasKey ? 1 : 0,
      // A copy starts switched off: the admin chooses the engine, then switches it on.
      enabled: false,
      status: hasKey ? SearchProviderStatus.ACTIVE : SearchProviderStatus.DISABLED,
      priority: source.priority,
      publicConfig: toInputJson(publicConfig),
      allowlistDomains: source.allowlistDomains,
      blocklistDomains: source.blocklistDomains,
      timeoutMs: source.timeoutMs,
      purpose: source.purpose,
      vendor: source.vendor,
      deepResearchOnly: source.deepResearchOnly,
      costMicroUsdPerCall: source.costMicroUsdPerCall,
      ...(source.templateId === null ? {} : { templateId: source.templateId }),
    };
    try {
      const created = await this.providers.create(data);
      this.audit.record(SearchProviderAuditEvent.DUPLICATED, actorId, {
        providerId: created.id,
        providerName: created.name,
        ...(source.vendor === null ? {} : { vendor: source.vendor }),
      });
      return sanitizeProvider(created);
    } catch (error) {
      throw isUniqueViolation(error) ? nameTaken(dto.name) : error;
    }
  }

  /**
   * One key for a vendor: it replaces the key of every live row of that vendor and nothing else (rows of other vendors, rows
   * made before vendors existed, archived rows). With `enableDefaults` the rows of the default plan are switched on too.
   */
  async setVendorKey(dto: VendorKeyDto, actorId: string): Promise<VendorKeyResult> {
    const rows = await this.providers.findActiveByVendor(dto.vendor);
    if (rows.length === 0) {
      throw new EntityNotFoundException('SearchProviderVendor', dto.vendor);
    }
    // The key goes only to rows that still point at the vendor's own host; a row moved elsewhere never receives it.
    const vendorHosts = new Set(
      (await this.templates.list())
        .filter((template) => template.vendor === dto.vendor)
        .map((template) => hostnameOf(template.baseUrl)),
    );
    const own = rows.filter((row) => vendorHosts.has(hostnameOf(row.baseUrl)));
    const encrypted = encryptString(JSON.stringify({ apiKey: dto.apiKey }));
    let enabled = 0;
    const changes = own.map((row) => {
      const data: SearchProviderUpdateInput = {
        encryptedSecret: encrypted,
        secretVersion: row.secretVersion + 1,
        validationError: null,
      };
      if (dto.enableDefaults === true && DEFAULT_ON_NAMES.has(row.name)) {
        data.enabled = true;
        data.status = SearchProviderStatus.ACTIVE;
        enabled += 1;
      } else if (row.status === SearchProviderStatus.DISABLED && !row.enabled) {
        data.status = SearchProviderStatus.ACTIVE;
      }
      return { id: row.id, data };
    });
    await this.providers.updateAll(changes);
    this.audit.record(SearchProviderAuditEvent.VENDOR_KEY_SET, actorId, {
      vendor: dto.vendor,
      rows: own.length,
    });
    return { vendor: dto.vendor, updated: own.length, enabled, skipped: rows.length - own.length };
  }

  /** What else uses a row, for the archive confirmation. */
  async usage(id: string): Promise<ProviderUsage> {
    const row = await this.loadActive(id);
    const [runs, same, askable] = await Promise.all([
      this.providers.countRuns(id),
      row.vendor === null ? Promise.resolve([]) : this.providers.findActiveByVendor(row.vendor),
      this.providers.findEnabled(),
    ]);
    return {
      providerId: row.id,
      name: row.name,
      runs,
      sameVendorRows: same.filter((other) => other.id !== id).map((other) => other.name),
      onlyAskableProvider: askable.length === 1 && askable[0]?.id === id,
      deepResearchOnly: row.deepResearchOnly,
    };
  }

  /**
   * Archive instead of delete: the run history stays, the row is never listed or asked, its key is discarded and its
   * unique name is freed (the row keeps a dated name) so the same name can be created again.
   */
  async archive(id: string, actorId: string): Promise<ArchiveResult> {
    const row = await this.loadActive(id);
    const at = new Date();
    await this.providers.update(id, {
      name: `${row.name} (archived ${at.toISOString().slice(0, 10)} ${id.slice(-6)})`,
      archivedAt: at,
      enabled: false,
      status: SearchProviderStatus.DISABLED,
      encryptedSecret: null,
      secretVersion: row.secretVersion + 1,
    });
    this.audit.record(SearchProviderAuditEvent.ARCHIVED, actorId, {
      providerId: id,
      providerName: row.name,
      ...(row.vendor === null ? {} : { vendor: row.vendor }),
    });
    return { id, archivedAt: at.toISOString() };
  }

  /** The admin topped the account up: the row is asked again. */
  async clearCredit(id: string, actorId: string): Promise<SanitizedSearchProvider> {
    const row = await this.loadActive(id);
    const updated = await this.providers.update(id, { creditExhaustedAt: null });
    this.health.reset(id);
    this.audit.record(SearchProviderAuditEvent.CREDIT_CLEARED, actorId, {
      providerId: id,
      providerName: row.name,
    });
    return sanitizeProvider(updated);
  }

  /** Whether search would ask the row now (the list shows why a row is quiet). */
  isAskable(row: SearchProvider): boolean {
    return row.enabled && row.status === SearchProviderStatus.ACTIVE && isAskableProvider(row);
  }

  private async duplicateConfig(
    source: SearchProvider,
    engineId: string | undefined,
  ): Promise<Record<string, unknown>> {
    const current = source.publicConfig as Record<string, unknown>;
    if (engineId === undefined) {
      return current;
    }
    const template =
      source.templateId === null ? null : await this.templates.findById(source.templateId);
    const config = template === null ? null : readTemplateConfig(template);
    if (config === null || (config.engines ?? []).length === 0) {
      throw configInvalid('This provider has no engines to choose from.');
    }
    // The row's own config, then the chosen engine's overlay: the admin's other edits to the copy source are kept.
    const next = publicConfigFor({ ...config, publicConfig: current }, engineId, undefined);
    if (next === null) {
      throw configInvalid('Choose one of the engines this provider offers.');
    }
    return next;
  }

  private async loadActive(id: string): Promise<SearchProvider> {
    const row = await this.providers.findById(id);
    if (row?.archivedAt !== null) {
      throw new EntityNotFoundException('SearchProvider', id);
    }
    return row;
  }
}
