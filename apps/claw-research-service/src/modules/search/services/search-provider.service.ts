import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';

import { toInputJson } from '../../../common/utilities/prisma-json.utility';
import { BusinessException } from '../../../common/errors/business.exception';
import { EntityNotFoundException } from '../../../common/errors/entity-not-found.exception';
import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';
import { ResearchErrorCode } from '../../../common/enums/research-error-code.enum';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { SearchProviderStatus } from '../../../common/enums/search-provider-status.enum';
import { decryptString, encryptString } from '../../../common/utilities/crypto.utility';
import { safeProviderValidationError } from '../../../common/utilities/stored-failure-text.utility';
import {
  PROVIDER_TRY_OUT_OF_CREDIT,
  PROVIDER_TRY_QUERY,
  PROVIDER_TRY_RESULTS,
} from '../constants/search-provider-audit.constants';
import { SearchAdapterFactory } from '../adapters/search-adapter.factory';
import { OllamaConnectorKeyClient } from '../clients/ollama-connector-key.client';
import { originOf } from '../utilities/base-url-origin.utility';
import { jobOnlyFlagsOf } from '../../vendor-read/utilities/job-only-flags.utility';
import { vendorReadConfigError } from '../../vendor-read/utilities/vendor-row.utility';
import { genericProviderConfigError } from '../utilities/generic-http-config.utility';
import { SearchProviderRepository } from '../repositories/search-provider.repository';
import { assertSerpApiEngineConfig } from '../utilities/serpapi-engine-config-guard.utility';
import { isOllamaCloudBaseUrl } from '../utilities/ollama-cloud-url.utility';
import { sanitizeProvider, sanitizeProviders } from '../utilities/provider-sanitizer.utility';
import { isUniqueViolation, nameTaken } from '../utilities/provider-errors.utility';
import { SearchProviderAuditService } from './search-provider-audit.service';
import { SearchProviderCreditService } from './search-provider-credit.service';
import { SearchProviderHealthService } from './search-provider-health.service';
import type { SanitizedSearchProvider } from '../types/sanitized-search-provider.types';
import type { ProviderTryResult, SearchProviderChoice } from '../types/search-provider-admin.types';
import type {
  ProviderHealthResult,
  SearchAdapterContext,
  SearchAdapterCredentials,
} from '../types/search.types';
import type { CreateSearchProviderDto } from '../dto/create-search-provider.dto';
import type { UpdateSearchProviderDto } from '../dto/update-search-provider.dto';
import type { SearchProvider, SearchProviderUpdateInput } from '../../../generated/prisma';

@Injectable()
export class SearchProviderService {
  private readonly logger = new Logger(SearchProviderService.name);

  constructor(
    private readonly repository: SearchProviderRepository,
    private readonly adapterFactory: SearchAdapterFactory,
    private readonly ollamaKey: OllamaConnectorKeyClient,
    private readonly health: SearchProviderHealthService,
    @Optional() private readonly audit?: SearchProviderAuditService,
    @Optional() private readonly credit?: SearchProviderCreditService,
  ) {}

  async list(): Promise<SanitizedSearchProvider[]> {
    return sanitizeProviders(await this.repository.list());
  }

  /**
   * What the chat research picker may show any research user: the rows search can ask now, with an id, a name
   * and a kind. No URL, no config, no key state, no archived or out-of-credit row.
   */
  async choices(): Promise<SearchProviderChoice[]> {
    // Job-only rows (deep research only, paid actor runs) are never offered to an ordinary user.
    const askable = (await this.repository.findEnabled()).filter(
      (row) => !row.deepResearchOnly && String(row.kind) !== 'ACTOR_RUN',
    );
    return askable.map((row) => ({
      id: row.id,
      name: row.name,
      kind: row.kind,
      enabled: true as const,
    }));
  }

  async getById(id: string): Promise<SanitizedSearchProvider> {
    return sanitizeProvider(await this.loadOrThrow(id));
  }

  async create(dto: CreateSearchProviderDto, actorId?: string): Promise<SanitizedSearchProvider> {
    assertSerpApiEngineConfig(dto.kind, dto.publicConfig);
    this.assertConfigAllowed(dto.kind, dto.baseUrl, dto.publicConfig ?? {});
    const existing = await this.repository.findByName(dto.name);
    if (existing !== null) {
      throw new BusinessException(
        'research.search_provider.name_taken',
        ResearchErrorCode.NAME_TAKEN,
        HttpStatus.CONFLICT,
        { name: dto.name },
      );
    }
    const encryptedSecret = this.encryptSecretConfig(dto.secretConfig);
    const created = await this.repository.create({
      kind: dto.kind,
      name: dto.name,
      description: dto.description,
      baseUrl: dto.baseUrl,
      encryptedSecret,
      secretVersion: encryptedSecret === undefined ? 0 : 1,
      enabled: dto.enabled ?? true,
      priority: dto.priority ?? 100,
      publicConfig: toInputJson(dto.publicConfig ?? {}),
      allowlistDomains: dto.allowlistDomains ?? [],
      blocklistDomains: dto.blocklistDomains ?? [],
      timeoutMs: dto.timeoutMs ?? 15_000,
      ...jobOnlyFlagsOf(dto.kind, dto.publicConfig),
    });
    this.auditChange(SearchProviderAuditEvent.CREATED, actorId, created);
    return sanitizeProvider(created);
  }

  async update(
    id: string,
    dto: UpdateSearchProviderDto,
    actorId?: string,
  ): Promise<SanitizedSearchProvider> {
    const existing = await this.loadOrThrow(id);
    assertSerpApiEngineConfig(existing.kind, dto.publicConfig);
    this.assertConfigAllowed(existing.kind, dto.baseUrl, dto.publicConfig);
    this.assertKeyFollowsHost(existing, dto);
    // A rename onto a name another row holds is a conflict, as it is on create.
    if (
      dto.name !== undefined &&
      dto.name !== existing.name &&
      (await this.repository.findByName(dto.name)) !== null
    ) {
      throw nameTaken(dto.name);
    }
    const data: SearchProviderUpdateInput = {
      name: dto.name,
      description: dto.description,
      baseUrl: dto.baseUrl,
      enabled: dto.enabled,
      priority: dto.priority,
      status: dto.status,
      allowlistDomains: dto.allowlistDomains,
      blocklistDomains: dto.blocklistDomains,
      timeoutMs: dto.timeoutMs,
    };
    if (dto.publicConfig !== undefined) {
      data.publicConfig = toInputJson(dto.publicConfig);
      Object.assign(data, jobOnlyFlagsOf(existing.kind, dto.publicConfig));
    }
    if (dto.secretConfig !== undefined) {
      const encrypted = this.encryptSecretConfig(dto.secretConfig);
      if (encrypted !== undefined) {
        data.encryptedSecret = encrypted;
        data.secretVersion = existing.secretVersion + 1;
      } else if (
        (existing.encryptedSecret ?? null) !== null &&
        originOf(dto.baseUrl) !== originOf(existing.baseUrl)
      ) {
        // The admin cleared the key while moving the provider to another host: it is cleared, not carried.
        data.encryptedSecret = null;
        data.secretVersion = existing.secretVersion + 1;
      }
    }
    const updated = await this.updateOrConflict(id, data, dto.name);
    this.auditChange(SearchProviderAuditEvent.UPDATED, actorId, updated);
    return sanitizeProvider(updated);
  }

  /** The adapter's error is raw (driver, network, URL) text: only a fixed sentence leaves here. */
  async testConnection(
    id: string,
    probe?: (provider: SearchProvider) => Promise<ProviderHealthResult>,
  ): Promise<ProviderHealthResult> {
    const provider = await this.loadOrThrow(id);
    // A paid vendor row is proved by the same sample read a job makes (`probe`, from the vendor-read module).
    const result =
      probe === undefined
        ? await this.adapterFactory
            .getAdapter(provider.kind)
            .healthCheck(await this.buildContext(provider))
        : await probe(provider);
    const errorMessage = safeProviderValidationError(result.errorMessage);
    await this.repository.update(id, {
      lastValidatedAt: new Date(),
      validationError: errorMessage,
      status: result.healthy ? SearchProviderStatus.ACTIVE : SearchProviderStatus.INVALID,
    });
    // An admin who fixed the account (or its billing) does not wait out a long cool-down.
    if (result.healthy) {
      this.health.reset(id);
    }
    return errorMessage === null ? result : { ...result, errorMessage };
  }

  /**
   * A public config never holds a key (it is listed to every user), and a custom (GENERIC_HTTP) provider needs a
   * valid mapping and a public https base URL. The sentence names a path, never a value.
   */
  private assertConfigAllowed(
    kind: string,
    baseUrl: string | undefined,
    publicConfig: Record<string, unknown> | undefined,
  ): void {
    const message =
      genericProviderConfigError(
        kind === (SearchProviderKind.GENERIC_HTTP as string),
        baseUrl,
        publicConfig,
      ) ?? (publicConfig === undefined ? null : vendorReadConfigError(kind, publicConfig));
    if (message !== null) {
      throw new BusinessException(
        'research.search_provider.config_invalid',
        ResearchErrorCode.CONFIG_INVALID,
        HttpStatus.BAD_REQUEST,
        { message },
      );
    }
  }

  /**
   * A saved key goes only to the host it was entered for. Moving a provider to another scheme, host or port
   * needs a new key in the same request (or an explicit clear); the stored key is never dropped or sent on silently.
   */
  private assertKeyFollowsHost(existing: SearchProvider, dto: UpdateSearchProviderDto): void {
    if (
      dto.baseUrl === undefined ||
      (existing.encryptedSecret ?? null) === null ||
      dto.secretConfig !== undefined ||
      originOf(dto.baseUrl) === originOf(existing.baseUrl)
    ) {
      return;
    }
    throw new BusinessException(
      'research.search_provider.key_required_for_new_host',
      ResearchErrorCode.SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST,
      HttpStatus.BAD_REQUEST,
    );
  }

  /**
   * Runs one sentence through the row and shows the first results. Records nothing; never throws the adapter's error.
   * The sentence is the fixed one unless the admin typed search words (already vetted by the caller). A paid vendor
   * row never comes here: it is tried through its own read path (`ProviderTryService`).
   */
  async tryOut(id: string, words?: string): Promise<ProviderTryResult> {
    const query = words ?? PROVIDER_TRY_QUERY;
    const provider = await this.loadOrThrow(id);
    const adapter = this.adapterFactory.getAdapter(provider.kind);
    const started = Date.now();
    try {
      const context = await this.buildContext(provider);
      const response = await adapter.search({ query, maxResults: PROVIDER_TRY_RESULTS }, context);
      return {
        ok: true,
        latencyMs: response.latencyMs,
        query,
        results: response.results
          .slice(0, PROVIDER_TRY_RESULTS)
          .map(({ title, url, snippet }) => ({ title, url, snippet })),
      };
    } catch (error) {
      // A vendor that says its account is empty is handled as in a search: the row is marked and the admins told once.
      const empty = SearchProviderCreditService.isOutOfCredit(error);
      const shown = empty
        ? PROVIDER_TRY_OUT_OF_CREDIT
        : (safeProviderValidationError(error instanceof Error ? error.message : undefined) ??
          undefined);
      if (empty) {
        await this.credit?.onSearchFailure(provider, error);
      }
      return {
        ok: false,
        latencyMs: Date.now() - started,
        query,
        results: [],
        errorMessage: shown,
        ...(shown === undefined ? {} : { reason: shown }),
      };
    }
  }

  /** Build an adapter call context from a DB row — decrypts secrets. */
  async buildContext(provider: SearchProvider): Promise<SearchAdapterContext> {
    const credentials = await this.resolveCredentials(provider);
    return {
      baseUrl: provider.baseUrl,
      credentials,
      publicConfig: provider.publicConfig as Record<string, unknown>,
      timeoutMs: provider.timeoutMs,
    };
  }

  // A keyless Ollama web provider borrows the Ollama connector's key, only for ollama.com.
  private async resolveCredentials(provider: SearchProvider): Promise<SearchAdapterCredentials> {
    const stored = this.decryptSecretConfig(provider.encryptedSecret);
    const mayBorrow =
      provider.kind === SearchProviderKind.OLLAMA_WEB &&
      (stored.apiKey ?? '') === '' &&
      isOllamaCloudBaseUrl(provider.baseUrl);
    const apiKey = mayBorrow ? await this.ollamaKey.getCloudApiKey() : undefined;
    return apiKey === undefined ? stored : { ...stored, apiKey };
  }

  /** The row of an id, or a not-found error for a missing or archived one. */
  async loadOrThrow(id: string): Promise<SearchProvider> {
    const provider = await this.repository.findById(id);
    if (provider === null || (provider.archivedAt ?? null) !== null) {
      throw new EntityNotFoundException('SearchProvider', id);
    }
    return provider;
  }

  /** Only ids and names go to the audit: never the secret config, a URL or a mapping. */
  private auditChange(
    event: SearchProviderAuditEvent.CREATED | SearchProviderAuditEvent.UPDATED,
    actorId: string | undefined,
    row: SearchProvider,
  ): void {
    if (actorId === undefined) {
      return;
    }
    this.audit?.record(event, actorId, {
      providerId: row.id,
      providerName: row.name,
      ...(row.vendor === null ? {} : { vendor: row.vendor }),
    });
  }

  /** A rename that lost a race for the name is a 409, not a 500. */
  private async updateOrConflict(
    id: string,
    data: SearchProviderUpdateInput,
    name: string | undefined,
  ): Promise<SearchProvider> {
    try {
      return await this.repository.update(id, data);
    } catch (error) {
      throw name !== undefined && isUniqueViolation(error) ? nameTaken(name) : error;
    }
  }

  private encryptSecretConfig(secret: Record<string, string> | undefined): string | undefined {
    return secret === undefined || Object.keys(secret).length === 0
      ? undefined
      : encryptString(JSON.stringify(secret));
  }

  private decryptSecretConfig(encrypted: string | null): SearchAdapterCredentials {
    if (encrypted === null) {
      return {};
    }
    try {
      const raw = JSON.parse(decryptString(encrypted)) as Record<string, string>;
      return {
        apiKey: raw['apiKey'],
        username: raw['username'],
        password: raw['password'],
        extra: raw,
      };
    } catch (error) {
      this.logger.warn(`Failed to decrypt search provider secret: ${String(error)}`);
      return {};
    }
  }
}
