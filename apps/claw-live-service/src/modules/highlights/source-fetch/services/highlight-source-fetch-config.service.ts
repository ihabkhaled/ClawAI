import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type HighlightAdminSourceFetchTestResult,
  type HighlightAdminSourceFetchUpdateRequest,
  type HighlightAdminSourceFetchView,
  HighlightErrorCode,
  HighlightSourceFetchTestStatus,
} from '@claw/shared-types';

import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HighlightSourceFetchClient } from '../clients/highlight-source-fetch.client';
import { HIGHLIGHT_SOURCE_FETCH_DEFAULTS } from '../constants/highlight-source-fetch.constants';
import { HighlightSourceFetchError } from '../errors/highlight-source-fetch.error';
import { HighlightSourceFetchConfigRepository } from '../repositories/highlight-source-fetch-config.repository';
import { HighlightSourceFetchDayRepository } from '../repositories/highlight-source-fetch-day.repository';
import type { HighlightSourceFetchEffective } from '../types/highlight-source-fetch-config.types';
import type {
  HighlightSourceFetchCallKind,
  HighlightSourceFetchSettings,
  HighlightStoredSourceFetchConfig,
} from '../types/highlight-source-fetch.types';
import { highlightSourceFetchTokenAad } from '../utilities/highlight-source-fetch-aad.utility';
import { highlightSourceFetchDay } from '../utilities/highlight-source-fetch-day.utility';
import { HighlightSourceFetchPauseService } from './highlight-source-fetch-pause.service';

/**
 * The paid fetch service's admin settings (ADR-302). The API token is sealed with ENCRYPTION_KEY, bound
 * to its row, write-only (the view says `hasToken` only) and never logged. A missing row means the
 * defaults: off, no token. `settings()` is what the fetch service reads: null means "make no paid call".
 */
@Injectable()
export class HighlightSourceFetchConfigService {
  private readonly logger = new Logger(HighlightSourceFetchConfigService.name);

  constructor(
    private readonly configs: HighlightSourceFetchConfigRepository,
    private readonly days: HighlightSourceFetchDayRepository,
    private readonly sealer: HighlightSecretSealerService,
    private readonly client: HighlightSourceFetchClient,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    private readonly pauses: HighlightSourceFetchPauseService,
  ) {}

  async view(): Promise<HighlightAdminSourceFetchView> {
    return this.toView(await this.configs.find());
  }

  async update(
    adminId: string,
    request: HighlightAdminSourceFetchUpdateRequest,
  ): Promise<HighlightAdminSourceFetchView> {
    if (request.apiToken !== undefined && request.clearToken === true) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    const current = await this.configs.find();
    const apiTokenCipher = this.tokenCipher(request, current);
    if (request.enabled && !this.isUsable(apiTokenCipher)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    const saved = await this.configs.save({
      enabled: request.enabled,
      apiTokenCipher,
      quality: request.quality,
      maxAttemptsPerJob: request.maxAttemptsPerJob,
      maxCallsPerDay: request.maxCallsPerDay,
      requestTimeoutSeconds: request.requestTimeoutSeconds,
      updatedBy: adminId,
    });
    // The administrator may have changed the plan or the key: ask the vendor again.
    this.pauses.clear();
    this.logger.log(
      `source fetch settings updated by admin ${adminId}: enabled=${String(request.enabled)} tokenReplaced=${String(request.apiToken !== undefined)} tokenCleared=${String(request.clearToken === true)} quality=${request.quality} attempts=${request.maxAttemptsPerJob} perDay=${request.maxCallsPerDay} timeout=${request.requestTimeoutSeconds}`,
    );
    return this.toView(saved);
  }

  /** Asks the service's account endpoint with the stored token. Only fixed fields come back. */
  async test(): Promise<HighlightAdminSourceFetchTestResult> {
    const stored = await this.configs.find();
    const apiToken = this.openToken(stored);
    if (apiToken === null) return this.testResult(HighlightSourceFetchTestStatus.NO_TOKEN);
    this.pauses.clear();
    const timeoutMs =
      (stored?.requestTimeoutSeconds ?? HIGHLIGHT_SOURCE_FETCH_DEFAULTS.requestTimeoutSeconds) *
      1000;
    try {
      const account = await this.client.account(apiToken, timeoutMs);
      return {
        status: HighlightSourceFetchTestStatus.OK,
        plan: account.plan,
        creditLeftUsd: account.creditLeftUsd,
      };
    } catch (error) {
      const isRejected = error instanceof HighlightSourceFetchError && error.failure === 'REJECTED';
      return this.testResult(
        isRejected
          ? HighlightSourceFetchTestStatus.REJECTED
          : HighlightSourceFetchTestStatus.UNREACHABLE,
      );
    }
  }

  /**
   * The settings in force with the token opened, or null: switched off, no token, no ENCRYPTION_KEY, a
   * token that cannot be opened, or a settings row that cannot be read (fail closed).
   */
  async settings(): Promise<HighlightSourceFetchSettings | null> {
    let stored: HighlightStoredSourceFetchConfig | null;
    try {
      stored = await this.configs.find();
    } catch {
      this.logger.warn('source fetch settings could not be read: no paid call is made');
      return null;
    }
    if (!stored?.enabled) return null;
    const apiToken = this.openToken(stored);
    if (apiToken === null) return null;
    return {
      apiToken,
      quality: stored.quality,
      maxAttemptsPerJob: stored.maxAttemptsPerJob,
      maxCallsPerDay: stored.maxCallsPerDay,
      requestTimeoutMs: stored.requestTimeoutSeconds * 1000,
    };
  }

  /** Takes one paid call of the UTC day. False when the day is full or the counter cannot be read (fail closed). */
  async admitCall(kind: HighlightSourceFetchCallKind, maxPerDay: number): Promise<boolean> {
    try {
      return await this.days.admit(highlightSourceFetchDay(), kind, maxPerDay);
    } catch {
      this.logger.warn(
        `source fetch daily counter could not be read: no paid ${kind} call is made`,
      );
      return false;
    }
  }

  /** A new token is sealed; `clearToken` removes it; otherwise the stored one stays. */
  private tokenCipher(
    request: HighlightAdminSourceFetchUpdateRequest,
    current: HighlightStoredSourceFetchConfig | null,
  ): string | null {
    if (request.apiToken !== undefined) {
      if (!this.sealer.isReady()) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
      }
      return this.sealer.seal(request.apiToken, highlightSourceFetchTokenAad());
    }
    return request.clearToken === true ? null : (current?.apiTokenCipher ?? null);
  }

  private isUsable(cipher: string | null): boolean {
    return cipher !== null && this.sealer.open(cipher, highlightSourceFetchTokenAad()) !== null;
  }

  private openToken(stored: HighlightStoredSourceFetchConfig | null): string | null {
    const cipher = stored?.apiTokenCipher ?? null;
    return cipher === null ? null : this.sealer.open(cipher, highlightSourceFetchTokenAad());
  }

  private testResult(status: HighlightSourceFetchTestStatus): HighlightAdminSourceFetchTestResult {
    return { status, plan: null, creditLeftUsd: null };
  }

  private async toView(
    stored: HighlightStoredSourceFetchConfig | null,
  ): Promise<HighlightAdminSourceFetchView> {
    return {
      ...this.effective(stored),
      hasToken: (stored?.apiTokenCipher ?? null) !== null,
      encryptionReady: this.sealer.isReady(),
      callsToday: await this.days.count(highlightSourceFetchDay()),
      maxSourceHeight: await this.maxSourceHeight(),
      updatedAt: stored?.updatedAt.toISOString() ?? null,
    };
  }

  /** The stored numbers and switch, or the defaults while there is no row. */
  private effective(
    stored: HighlightStoredSourceFetchConfig | null,
  ): HighlightSourceFetchEffective {
    const source = stored ?? HIGHLIGHT_SOURCE_FETCH_DEFAULTS;
    // Named one by one: spreading the stored row would carry the sealed token into the answer.
    return {
      enabled: source.enabled,
      quality: source.quality,
      maxAttemptsPerJob: source.maxAttemptsPerJob,
      maxCallsPerDay: source.maxCallsPerDay,
      requestTimeoutSeconds: source.requestTimeoutSeconds,
    };
  }

  /** The active policy's `maxSourceHeight`; null when the policy cannot be read. */
  private async maxSourceHeight(): Promise<number | null> {
    try {
      return (await this.policy.active()).config.maxSourceHeight;
    } catch {
      return null;
    }
  }
}
