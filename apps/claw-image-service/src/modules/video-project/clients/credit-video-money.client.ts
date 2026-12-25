import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PLAN_SLUG_FREE } from '@claw/shared-constants';
import {
  ENTITLEMENTS_ADAPTER,
  EntitlementsAdapter,
  type PaygMediaQuoteItem,
  PaygMeter,
} from '@claw/shared-entitlements';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { IMAGE_PROVIDER_CONNECTORS, VIDEO_PROVIDER_CONNECTORS } from '../../../common/constants';
import { buildInterServiceAuthHeader, httpGet, httpPost } from '@common/utilities';
import type {
  MediaPriceItem,
  MoneyQuote,
  MusicMakerPort,
  VideoAccount,
  VideoMoneyPort,
  VideoUnits,
  VoiceMakerPort,
} from '../types/video-ports.types';
import {
  MS_PER_SECOND,
  VIDEO_MUSIC_PORT,
  VIDEO_PICTURE_MODEL,
  VIDEO_PICTURE_PROVIDER,
  VIDEO_VOICE_PORT,
} from '../constants/video-project-runtime.constants';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { isFilmedVideoBlocked } from '../../../common/utilities/filmed-video-plan.utility';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';

const JOB_REFUND_ROUTE = '/api/v1/internal/credit/job-refund';
const WALLET_ROUTE = '/api/v1/internal/credit/wallet';

const walletAnswer = z.object({
  availableMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

const refundAnswer = z.object({
  pending: z.boolean(),
  refundedMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

/**
 * The video project's money, all through auth-service's pay-as-you-go routes. A price is only ever the answer of the
 * meter's media quote (the margin is added there and nowhere else); a model with no price is refused, never guessed.
 */
@Injectable()
export class CreditVideoMoneyClient implements VideoMoneyPort {
  private readonly logger = new Logger(CreditVideoMoneyClient.name);

  constructor(
    private readonly meter: PaygMeter,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
    private readonly settings: MediaSettingsService,
    @Optional()
    @Inject(VIDEO_VOICE_PORT)
    private readonly voice?: Pick<VoiceMakerPort, 'priceItem'>,
    @Optional()
    @Inject(VIDEO_MUSIC_PORT)
    private readonly music?: Pick<MusicMakerPort, 'priceItem'>,
  ) {}

  async quote(input: { userId: string; units: VideoUnits }): Promise<MoneyQuote> {
    const entries = this.itemsOf(input.units);
    if (entries === null) return { ok: false, code: 'UNPRICED' };
    if (entries.length === 0) return { ok: true, priceMicroUsd: 0, lines: [] };
    try {
      const answer = await this.meter.quoteMedia(entries.map((entry) => entry.item));
      const lines: { ref: string; chargeMicroUsd: number }[] = [];
      for (const [index, verdict] of answer.items.entries()) {
        const ref = entries.at(index)?.ref ?? '';
        if (verdict.status !== 'PRICED') return { ok: false, code: 'UNPRICED', ref };
        lines.push({ ref, chargeMicroUsd: verdict.chargeMicroUsd });
      }
      return { ok: true, priceMicroUsd: answer.totalMicroUsd, lines };
    } catch {
      this.logger.warn('media quote did not answer');
      return { ok: false, code: 'UNAVAILABLE' };
    }
  }

  /**
   * Who is asking, and what they can spend. `hasPaygCredit` is false for everyone while metering is off (nothing can
   * be charged), so a paid plan's credit is read from the wallet itself, which answers the same with metering on or
   * off. A wallet that cannot be read throws: nothing is guessed.
   */
  async account(userId: string): Promise<VideoAccount> {
    const ent = await this.entitlements.getEntitlements(userId);
    if (ent.isAdmin) return { isFreePlan: false, canBuy: true };
    const onFreePlan = ent.plan?.slug === PLAN_SLUG_FREE;
    if (onFreePlan && ent.hasPaygCredit !== true) return { isFreePlan: true, canBuy: false };
    const availableMicroUsd = await this.walletAvailableMicroUsd(userId);
    return {
      isFreePlan: false,
      canBuy: availableMicroUsd > 0,
      availableMicroUsd,
      // Filmed video needs a paid plan, also when the account bought credit.
      ...(isFilmedVideoBlocked(ent) ? { filmedBlocked: true } : {}),
    };
  }

  private async walletAvailableMicroUsd(userId: string): Promise<number> {
    const raw = await httpGet<unknown>(
      `${AppConfig.get().AUTH_SERVICE_URL}${WALLET_ROUTE}/${encodeURIComponent(userId)}`,
      { headers: { Authorization: buildInterServiceAuthHeader() } },
    );
    return walletAnswer.parse(raw).availableMicroUsd;
  }

  async refundHolds(input: {
    userId: string;
    since: Date;
    requestIds: readonly string[];
  }): Promise<{ pending: boolean; refundedMicroUsd: number }> {
    if (input.requestIds.length === 0) return { pending: false, refundedMicroUsd: 0 };
    const raw = await httpPost<unknown>(
      `${AppConfig.get().AUTH_SERVICE_URL}${JOB_REFUND_ROUTE}`,
      {
        userId: input.userId,
        since: input.since.toISOString(),
        requestIds: [...input.requestIds],
        reason: 'NO_FILE',
      },
      {
        timeout:
          this.settings.readMediaNumber(MEDIA_SETTING_KEYS.videoRefundTimeoutSeconds) *
          MS_PER_SECOND,
        headers: { Authorization: buildInterServiceAuthHeader() },
      },
    );
    return refundAnswer.parse(raw);
  }

  /** The lines of the quote, or null when a step cannot be priced at all (a voice or music with no maker). */
  private itemsOf(units: VideoUnits): { ref: string; item: PaygMediaQuoteItem }[] | null {
    const entries: { ref: string; item: PaygMediaQuoteItem }[] = units.shots.map((shot) => ({
      ref: shot.ref,
      item: {
        // Prices are kept under the connector (GROK), never under the filming adapter (VIDEO_GROK).
        provider: VIDEO_PROVIDER_CONNECTORS.get(shot.provider) ?? shot.provider,
        model: shot.priceKey,
        videoSeconds: shot.seconds,
      },
    }));
    for (const picture of units.pictures) {
      entries.push({
        ref: picture.ref,
        item: {
          provider: IMAGE_PROVIDER_CONNECTORS.get(VIDEO_PICTURE_PROVIDER) ?? VIDEO_PICTURE_PROVIDER,
          model: VIDEO_PICTURE_MODEL,
          imageUnits: picture.count,
        },
      });
    }
    if (units.voice !== null) {
      if (this.voice === undefined) return null;
      entries.push({
        ref: units.voice.ref,
        item: this.toItem(this.voice.priceItem(units.voice.characters)),
      });
    }
    if (units.music !== null) {
      if (this.music === undefined) return null;
      entries.push({
        ref: units.music.ref,
        item: this.toItem(this.music.priceItem(units.music.units)),
      });
    }
    return entries;
  }

  private toItem(item: MediaPriceItem): PaygMediaQuoteItem {
    return { ...item };
  }
}
