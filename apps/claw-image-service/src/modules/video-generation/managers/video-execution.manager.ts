import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { isPaygCreditExhaustedError, type PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';
import { buildInterServiceAuthHeader, httpGet } from '@common/utilities';

import { AppConfig } from '../../../app/config/app.config';
import { VideoFailureCode } from '../../../common/enums';
import { BusinessException } from '../../../common/errors';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import {
  MS_PER_MINUTE,
  MS_PER_SECOND,
  VIDEO_CANCELLED_RELEASE_REASON,
  VIDEO_HEIGHT_PIXELS_DEFAULT,
  VIDEO_MAX_BYTES,
  VIDEO_MIME_TYPE,
  VIDEO_PAYG_NOMINAL_OUTPUT_TOKENS,
  VIDEO_PAYG_PROMPT_TOKENS,
  VIDEO_STALE_RELEASE_REASON,
  VIDEO_STORE_FAILED_RELEASE_REASON,
} from '../constants/video-generation.constants';
import type {
  ConnectorConfigResponse,
  ExecuteVideoInput,
  ExecuteVideoResult,
  VideoProviderClient,
  VideoProviderConfig,
  VideoSettlement,
} from '../types/video-generation.types';
import type { VideoClipSource } from '../types/video-clip-stream.types';
import { VideoProviderRegistryManager } from './video-provider-registry.manager';
import { isHoldClosed, markHoldClosed } from '../utilities/video-hold-closed.utility';
import { isVideoCancelledError, videoCancelled } from '../utilities/video-cancel.utility';
import { resolveVideoClip } from '../utilities/video-clip-source.utility';
import { uploadVideoClip } from '../utilities/video-clip-upload.utility';
import { currentVideoModelId } from '../utilities/video-model-rename.utility';
import { meteredVideoModelKey } from '../utilities/video-price-key.utility';
import { defaultVideoBaseUrl } from '../utilities/video-provider-base-url.utility';
import { videoFailure } from '../utilities/video-provider-error.utility';
import { videoWaitBudgetMs } from '../utilities/video-wait-budget.utility';
import { abandonedVideoHold, videoSettlement } from '../utilities/video-settlement.utility';

/**
 * One paid video generation: reserve a hold sized on the clip's SECONDS, start the
 * provider's long-running job, poll it, fetch and store the clip, then hand back a
 * settlement the caller finalizes only after the asset row is written (rule 37
 * item 17). A failure anywhere before that releases the hold: the user got no
 * video, so the user pays nothing.
 */
@Injectable()
export class VideoExecutionManager {
  private readonly logger = new Logger(VideoExecutionManager.name);

  constructor(
    private readonly payg: PaygMeter,
    private readonly registry: VideoProviderRegistryManager,
    private readonly settings: MediaSettingsService,
  ) {}

  async execute(asked: ExecuteVideoInput): Promise<ExecuteVideoResult> {
    const input = { ...asked, model: currentVideoModelId(asked.model) };
    const startedAt = Date.now();
    const { connector, client } = this.registry.resolve(input.provider);
    const heightPixels = input.heightPixels ?? VIDEO_HEIGHT_PIXELS_DEFAULT;
    const resuming = input.resumeOperationId !== undefined;
    // A resumed job is checked only once its hold is back, so that a Stop charges the bought job.
    if (!resuming) {
      await this.assertNotCancelled(input, undefined);
    }
    // A first run reads the key before any hold. A resumed job takes its hold back first, so that a
    // key that can no longer be read releases it.
    const readConfig = (): Promise<VideoProviderConfig> =>
      this.fetchConnectorConfig(connector, input.provider);
    const early = resuming ? undefined : await readConfig();
    const heldSince = input.heldSince ?? (resuming ? undefined : Date.now());
    const hold = await this.whenReady(input, () =>
      this.reserveVideoHold(input, connector, heightPixels),
    );
    await this.recordHold(input, hold);

    let clip: VideoClipSource;
    let seconds = input.durationSeconds;
    try {
      await this.assertNotCancelled(input, hold, resuming);
      const config = early ?? (await this.whenReady(input, readConfig));
      const operationId =
        input.resumeOperationId ?? (await this.startOnce(input, client, config, heightPixels));
      const done = await this.waitForVideo(input, client, config, operationId, hold, heldSince);
      seconds = this.measuredSeconds(input, done.durationSeconds);
      clip = await resolveVideoClip(client, config, done.downloadUrl);
    } catch (error: unknown) {
      // A user Stop has already closed the hold (released, or finalized once the vendor had the job).
      if (!isVideoCancelledError(error) && !isHoldClosed(error)) {
        // Idempotent on the auth side: a hold already released is a no-op.
        await this.payg.release(hold, 'PROVIDER_ERROR');
      }
      throw error;
    }
    try {
      await this.assertNotCancelled(input, hold, true);
      if (clip.sizeBytes === 0) {
        await this.payg.release(hold, 'PROVIDER_ERROR');
        throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'the provider sent an empty file');
      }
      if (clip.sizeBytes > VIDEO_MAX_BYTES) {
        await this.payg.release(hold, VIDEO_STORE_FAILED_RELEASE_REASON);
        throw videoFailure(VideoFailureCode.VIDEO_TOO_LARGE, `${String(clip.sizeBytes)} bytes`);
      }

      const settlement = videoSettlement(hold, seconds);
      let fileId: string;
      try {
        fileId = await this.storeVideo(input, clip);
      } catch (error: unknown) {
        await this.releaseUnpersisted(settlement);
        throw error;
      }
      return {
        fileId,
        sizeBytes: clip.sizeBytes,
        mimeType: VIDEO_MIME_TYPE,
        durationSeconds: seconds,
        priceKey: meteredVideoModelKey(input.model, heightPixels),
        latencyMs: Date.now() - startedAt,
        settlement,
      };
    } finally {
      await clip.dispose();
    }
  }

  /**
   * A resumed job runs while the other services are still starting after the same restart, and its
   * film is already bought: a failed step is tried again, one poll gap apart, while the wait allows.
   * A first run tries once.
   */
  private async whenReady<T>(input: ExecuteVideoInput, step: () => Promise<T>): Promise<T> {
    const { heldSince, resumeOperationId } = input;
    const gap = this.pollMs();
    const budget =
      resumeOperationId === undefined || heldSince === undefined
        ? 0
        : videoWaitBudgetMs(this.configuredWaitMs(), Date.now() - heldSince);
    for (let waited = 0; ; waited += gap) {
      try {
        return await step();
      } catch (error: unknown) {
        if (waited + gap >= budget) {
          throw error;
        }
        this.logger.warn(`resume: generationId=${input.generationId} not ready, trying again`);
        await this.sleep(gap);
      }
    }
  }

  private configuredWaitMs(): number {
    return (
      this.settings.readMediaNumber(MEDIA_SETTING_KEYS.videoShotTimeoutMinutes) * MS_PER_MINUTE
    );
  }

  private pollMs(): number {
    return this.settings.readMediaNumber(MEDIA_SETTING_KEYS.videoPollSeconds) * MS_PER_SECOND;
  }

  /** Finalizes a paid attempt on its measured seconds, after the clip is persisted. */
  async settle(settlement: VideoSettlement): Promise<void> {
    await this.payg.finalize(settlement.hold, settlement.usage, settlement.calls);
    this.logger.log(
      `videoSettlement reservationId=${String(settlement.hold.reservationId)} outcome=FINALIZED videoSeconds=${String(settlement.calls.videoSeconds ?? 0)} heldMicroUsd=${String(settlement.hold.heldMicroUsd)}`,
    );
  }

  /** Finalizes a hold known only by its id, for a job the vendor has: the asked seconds, nothing guessed lower. */
  async settleAbandoned(reservationId: string, askedSeconds: number): Promise<void> {
    await this.settle(videoSettlement(abandonedVideoHold(reservationId), askedSeconds));
  }

  /** Gives the hold back when the clip could not be persisted. */
  async releaseUnpersisted(settlement: VideoSettlement): Promise<void> {
    await this.payg.release(settlement.hold, VIDEO_STORE_FAILED_RELEASE_REASON);
    this.logger.warn(
      `videoSettlement reservationId=${String(settlement.hold.reservationId)} outcome=RELEASED reason=STORE_FAILED`,
    );
  }

  /** Gives back the hold of an attempt whose process died (stale-job recovery). */
  async releaseAbandoned(reservationId: string, generationId: string): Promise<void> {
    await this.payg.release(abandonedVideoHold(reservationId), VIDEO_STALE_RELEASE_REASON);
    this.logger.log(
      `videoSettlement reservationId=${reservationId} generationId=${generationId} outcome=RELEASED reason=INTERRUPTED`,
    );
  }

  /** Starts the vendor job and tells the caller its id at once, so a restart polls it and never buys it twice. */
  private async startOnce(
    input: ExecuteVideoInput,
    client: VideoProviderClient,
    config: VideoProviderConfig,
    heightPixels: number,
  ): Promise<string> {
    const operationId = await client.start(config, {
      model: input.model,
      prompt: input.prompt,
      durationSeconds: input.durationSeconds,
      aspectRatio: input.aspectRatio,
      heightPixels,
      ...(input.sourceImage === undefined ? {} : { sourceImage: input.sourceImage }),
      ...(input.referenceImages === undefined ? {} : { referenceImages: input.referenceImages }),
    });
    try {
      await input.onOperation(operationId);
    } catch {
      // The vendor has the job: failing here would buy another. Only a restart now would lose it.
      this.logger.error(`startOnce: could not store the job id of ${input.generationId}`);
    }
    return operationId;
  }

  /** Overridable in tests so a poll loop does not really wait. */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  private async waitForVideo(
    input: ExecuteVideoInput,
    client: VideoProviderClient,
    config: VideoProviderConfig,
    operationId: string,
    hold: PaygHold,
    heldSince: number | undefined,
  ): Promise<{ downloadUrl: string; durationSeconds?: number }> {
    const configuredMs = this.configuredWaitMs();
    // A restart that cannot tell how long the hold has been held has no time to wait with.
    const waitMs =
      heldSince === undefined ? 0 : videoWaitBudgetMs(configuredMs, Date.now() - heldSince);
    if (waitMs <= 0) {
      // The vendor has the job: it is ours to pay. Finalize while the hold still lives; never wait past it.
      await this.settleStoppedJob(input, hold);
      throw markHoldClosed(
        videoFailure(
          VideoFailureCode.GENERATION_TIMED_OUT,
          'no time is left inside the payment hold',
        ),
      );
    }
    const pollMs = this.pollMs();
    const deadline = Date.now() + Math.max(0, waitMs);
    while (Date.now() < deadline) {
      await this.sleep(pollMs);
      await this.assertNotCancelled(input, hold, true);
      const result = await client.poll(config, operationId);
      if (result.state === 'DONE') {
        return {
          downloadUrl: result.downloadUrl,
          ...(result.durationSeconds === undefined
            ? {}
            : { durationSeconds: result.durationSeconds }),
        };
      }
      if (result.state === 'FAILED') {
        this.logger.warn(
          `waitForVideo: provider=${input.provider} generationId=${input.generationId} failed — ${result.detail}`,
        );
        throw videoFailure(result.code, result.detail);
      }
    }
    throw videoFailure(
      VideoFailureCode.GENERATION_TIMED_OUT,
      `no result after ${String(Math.max(0, waitMs) / MS_PER_SECOND)}s`,
    );
  }

  /** Never bills more than was held, and never less than the clip that was asked for is trusted. */
  private measuredSeconds(input: ExecuteVideoInput, reported: number | undefined): number {
    return reported === undefined || reported <= 0
      ? input.durationSeconds
      : Math.min(reported, input.durationSeconds);
  }

  /**
   * A user Stop. Before the vendor has the job the hold is released and nothing is paid. Once the vendor
   * has it the job is billed to us whatever the user does, so the hold is FINALIZED on the asked seconds
   * first: a released hold is never charged later.
   */
  private async assertNotCancelled(
    input: ExecuteVideoInput,
    hold: PaygHold | undefined,
    vendorHasJob = false,
  ): Promise<void> {
    if (!(await input.isCancelled())) {
      return;
    }
    if (hold !== undefined && vendorHasJob) {
      await this.settleStoppedJob(input, hold);
    } else if (hold !== undefined) {
      await this.payg.release(hold, VIDEO_CANCELLED_RELEASE_REASON);
    }
    this.logger.log(
      `execute: cancelled — provider=${input.provider} generationId=${input.generationId} vendorHasJob=${String(vendorHasJob)} hold=${hold === undefined ? 'none' : 'closed'}`,
    );
    throw videoCancelled();
  }

  private async settleStoppedJob(input: ExecuteVideoInput, hold: PaygHold): Promise<void> {
    try {
      await this.settle(videoSettlement(hold, input.durationSeconds));
    } catch {
      this.logger.error(
        `settleStoppedJob: could not finalize generationId=${input.generationId}; the sweeper reclaims the hold`,
      );
    }
  }

  private async reserveVideoHold(
    input: ExecuteVideoInput,
    connector: string,
    heightPixels: number,
  ): Promise<PaygHold> {
    try {
      const hold = await this.payg.reserve({
        userId: input.userId,
        requestId: input.requestId,
        provider: connector,
        // The PRICE row: the model id with its size, the row the routing seed prices per second.
        model: meteredVideoModelKey(input.model, heightPixels),
        surface: PaygSurface.VIDEO,
        promptTokens: VIDEO_PAYG_PROMPT_TOKENS,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: VIDEO_PAYG_NOMINAL_OUTPUT_TOKENS,
        // EXPECTED seconds: the whole hold, since a video model has no token price.
        videoSeconds: input.durationSeconds,
      });
      this.logger.log(
        `reserveVideoHold: provider=${connector} model=${input.model} height=${String(heightPixels)} seconds=${String(input.durationSeconds)} metered=${String(hold.metered)} held=${String(hold.heldMicroUsd)}`,
      );
      return hold;
    } catch (error: unknown) {
      if (isPaygCreditExhaustedError(error)) {
        this.logger.warn(
          `reserveVideoHold: refused provider=${connector} code=${error.errorCode} available=${String(error.availableMicroUsd)}`,
        );
        throw new BusinessException(
          'Video generation is not covered by the available credit',
          error.errorCode,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      this.logger.error('reserveVideoHold: unexpected meter failure');
      throw error;
    }
  }

  private async recordHold(input: ExecuteVideoInput, hold: PaygHold): Promise<void> {
    if (!hold.metered || hold.reservationId === null) {
      return;
    }
    try {
      await input.onHoldReserved(hold.reservationId);
    } catch {
      this.logger.warn(
        `recordHold: could not store reservationId=${hold.reservationId} generationId=${input.generationId}`,
      );
    }
  }

  private async fetchConnectorConfig(
    connector: string,
    provider: string,
  ): Promise<VideoProviderConfig> {
    const config = AppConfig.get();
    const url = `${config.CONNECTOR_SERVICE_URL}/api/v1/internal/connectors/config?provider=${encodeURIComponent(connector)}`;
    try {
      const result = await httpGet<ConnectorConfigResponse>(url, {
        timeout: 10_000,
        headers: { Authorization: buildInterServiceAuthHeader() },
      });
      return {
        apiKey: result.apiKey,
        baseUrl: result.baseUrl ?? defaultVideoBaseUrl(provider),
      };
    } catch {
      this.logger.error(`fetchConnectorConfig: failed to fetch config for ${connector}`);
      throw videoFailure(VideoFailureCode.CONNECTOR_NOT_CONFIGURED, connector);
    }
  }

  private async storeVideo(input: ExecuteVideoInput, clip: VideoClipSource): Promise<string> {
    try {
      return await uploadVideoClip(clip, {
        userId: input.userId,
        filename: `generated-${String(Date.now())}.mp4`,
        mimeType: VIDEO_MIME_TYPE,
      });
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(`storeVideo: file-service refused the generated video: ${detail}`);
      throw videoFailure(VideoFailureCode.STORAGE_FAILED, detail);
    }
  }
}
