import { randomUUID } from 'node:crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import type { FileIntent } from '@claw/shared-types';
import {
  CachedSettingsReader,
  type SettingDefinition,
  type SettingType,
  type SettingValueByType,
} from '@claw/shared-settings';
import type { RouterProvider } from '../../../generated/prisma';
import { GeminiRouterAdapter } from '../adapters/gemini-router.adapter';
import { LegacyLocalRouterAdapter } from '../adapters/legacy-local-router.adapter';
import { OllamaCloudRouterAdapter } from '../adapters/ollama-cloud-router.adapter';
import {
  TURN_INTENT_CACHE_MAX_ENTRIES,
  TURN_INTENT_CACHE_TTL_MS,
  TURN_INTENT_MIN_CONFIDENCE,
} from '../constants/turn-intent.constants';
import { fileUnderstandingSettings } from '../settings/file-understanding.settings';
import type {
  FileFallbackRequest,
  FileUnderstandingLimits,
} from '../types/file-understanding.types';
import { RouterConfigurationRepository } from '../repositories/router-configuration.repository';
import type { RouterInferenceProvider } from '../types/router-inference.types';
import type {
  TurnIntentAnswer,
  TurnIntentCacheEntry,
  TurnIntentRequest,
} from '../types/turn-intent.types';
import { isChainServiceable, resolveChain } from '../utilities/router-chain-resolution.utility';
import { unreadableParts } from '../utilities/file-answer.utility';
import { fallbackFileIntent } from '../utilities/file-fallback.utility';
import {
  applyFileIntent,
  applyMediaIntent,
  buildTurnIntentPrompt,
  preferTurnIntentModels,
  turnIntentCacheKey,
  turnIntentValidator,
} from '../utilities/turn-intent.utility';
import { RouterInferenceCoordinatorManager } from './router-inference-coordinator.manager';

/**
 * Asks a model what a turn wants PRODUCED — text, an image, a file… — in any
 * language (ADR-218). Keyword tables misrouted pasted code, rewrites and
 * non-English posts to file and image jobs; a model reads the request.
 *
 * It rides the cloud router's published chain, adapters and coordinator, so it
 * is metered against the user's wallet exactly like a router call and obeys
 * the same deadline, retry and repair rules. Every failure — no published or
 * enabled configuration, nothing runnable, timeout, malformed answer, a
 * thrown error — is `null`, and the caller falls back to the keyword path.
 * It never throws into routing.
 */
@Injectable()
export class TurnIntentManager {
  private readonly logger = new Logger(TurnIntentManager.name);
  private readonly cache = new Map<string, TurnIntentCacheEntry>();

  constructor(
    private readonly configurations: RouterConfigurationRepository,
    private readonly coordinator: RouterInferenceCoordinatorManager,
    private readonly gemini: GeminiRouterAdapter,
    private readonly ollamaCloud: OllamaCloudRouterAdapter,
    private readonly legacyLocal: LegacyLocalRouterAdapter,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  /** Off = the admin switch: file requests are read by keywords, as before the file list existed. */
  get readsFiles(): boolean {
    return this.fileLimits().enabled;
  }

  /** The strict reading used when no model may or did answer. Null = answer in chat. */
  fallback(request: FileFallbackRequest): FileIntent | null {
    return fallbackFileIntent(request, this.fileLimits());
  }

  private read<T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T] {
    try {
      return this.settings?.get(definition) ?? definition.default;
    } catch {
      // Not in the loaded registry yet: the shipped default applies.
      return definition.default;
    }
  }

  private fileLimits(): FileUnderstandingLimits {
    const defined = fileUnderstandingSettings;
    return {
      enabled: this.read(defined.fileIntentEnabled),
      maxOps: this.read(defined.fileIntentMaxOps),
      maxSources: this.read(defined.fileIntentMaxSources),
      askConfidence: this.read(defined.fileIntentAskConfidencePercent) / 100,
      fallbackMaxChars: this.read(defined.fileFallbackMaxChars),
      fallbackMaxWords: this.read(defined.fileFallbackMaxWords),
      fallbackMaxCreateWords: this.read(defined.fileFallbackMaxCreateWords),
    };
  }

  async classify(
    request: TurnIntentRequest,
    now: () => number = Date.now,
  ): Promise<TurnIntentAnswer | null> {
    const key = turnIntentCacheKey(request);
    const cached = this.cache.get(key);
    if (cached !== undefined && cached.expiresAt > now()) {
      return cached.answer;
    }
    const answer = await this.askSafely(request);
    // No answer is not remembered: the same words a moment later deserve a new try.
    if (answer !== null) this.remember(key, answer, now());
    return answer;
  }

  /** Same adapter set as CloudRouterManager: one per router provider. */
  private get providers(): ReadonlyMap<RouterProvider, RouterInferenceProvider> {
    return new Map<RouterProvider, RouterInferenceProvider>([
      [this.gemini.provider, this.gemini],
      [this.ollamaCloud.provider, this.ollamaCloud],
      [this.legacyLocal.provider, this.legacyLocal],
    ]);
  }

  private async askSafely(request: TurnIntentRequest): Promise<TurnIntentAnswer | null> {
    try {
      return await this.ask(request);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`classify: turn intent failed - ${message} — keywords decide`);
      return null;
    }
  }

  private async ask(request: TurnIntentRequest): Promise<TurnIntentAnswer | null> {
    const snapshot = await this.configurations.findPublishedSnapshot();
    if (!snapshot?.enabled) {
      this.logger.debug('classify: no enabled router configuration — keywords decide');
      return null;
    }
    const providers = this.providers;
    const resolution = resolveChain(snapshot, new Set(providers.keys()));
    if (!isChainServiceable(snapshot, resolution)) {
      this.logger.debug('classify: no runnable router chain entry — keywords decide');
      return null;
    }

    const limits = this.fileLimits();
    const outcome = await this.coordinator.runValidated(providers, {
      traceId: randomUUID(),
      // Carried, never derived: the classifier is a paid router call and is
      // metered against the sender's wallet; no user = unmetered (owner decision).
      userId: request.userId,
      prompt: buildTurnIntentPrompt(
        limits.enabled ? request : { ...request, fileManifest: undefined },
        limits.maxSources,
      ),
      chain: preferTurnIntentModels(
        resolution.runnable,
        this.read(fileUnderstandingSettings.turnIntentAttemptTimeoutMs),
      ),
      totalDeadlineMs: Math.min(
        this.read(fileUnderstandingSettings.turnIntentTimeoutMs),
        snapshot.totalDeadlineMs,
      ),
      maxAttempts: snapshot.maxAttempts,
      minConfidence: TURN_INTENT_MIN_CONFIDENCE,
      validator: turnIntentValidator(),
    });
    if (!outcome.ok) {
      this.logger.warn(`classify: turn intent chain failed (${outcome.code}) — keywords decide`);
      return null;
    }
    this.logger.log(
      `classify: turn intent=${outcome.decision.intent} confidence=${String(outcome.decision.confidence)}`,
    );
    const unreadable = limits.enabled ? unreadableParts(outcome.decision.file) : null;
    if (unreadable !== null) {
      this.logger.warn(`classify: file part unreadable (${unreadable}) — the words decide`);
    }
    return applyMediaIntent(applyFileIntent(outcome.decision, request, limits), request);
  }

  /** A bounded Map: the oldest entry goes first once the cap is reached. */
  private remember(key: string, answer: TurnIntentAnswer, at: number): void {
    if (this.cache.size >= TURN_INTENT_CACHE_MAX_ENTRIES && !this.cache.has(key)) {
      const oldest = this.cache.keys().next();
      if (oldest.done !== true) this.cache.delete(oldest.value);
    }
    this.cache.set(key, { answer, expiresAt: at + TURN_INTENT_CACHE_TTL_MS });
  }
}
