import { Injectable, Logger } from '@nestjs/common';
import { isPaygCreditExhaustedError, PaygMeter } from '@claw/shared-entitlements';
import { BillingErrorCode, PaygSurface } from '@claw/shared-types';
import { TranscriptionCreditRefusalCode, TranscriptionReserveStatus } from '../../../common/enums';
import { TranscriptionResponseError } from '../../../common/errors';
import {
  TRANSCRIPTION_PAYG_UNIT_PRICED_OUTPUT_TOKENS,
  TRANSCRIPTION_READ_PAYG_REQUEST_ID_PREFIX,
} from '../constants/transcription-payg.constants';
import {
  type TranscriptionMeterHold,
  type TranscriptionMeterInput,
  type TranscriptionProviderResult,
  type TranscriptionReserveOutcome,
} from '../types/transcription.types';
import {
  estimateGeminiAudioTokens,
  estimateGeminiPromptTokens,
  estimateTranscriptOutputTokens,
  holdAudioSeconds,
  isPerSecondPricedProvider,
  measuredTokenUsage,
  settledAudioSeconds,
  transcriptionRefusal,
  transcriptionRefusalCode,
  transcriptionReleaseReason,
  transcriptionRequestId,
} from '../utilities/transcription-payg.utility';
import { unusableReasonOf } from '../utilities/transcription-unusable.utility';

/**
 * PAYG metering for one transcription attempt (multimodal batch 4).
 *
 * Thin by design, the same shape as image-service's
 * `ImageExecutionManager#callMeteredCloudProvider`: reserve → the caller makes
 * the provider call → finalize on MEASURED units, or release. Whether the
 * uploader actually pays is auth-service's decision (ADR-082) — an exempt
 * provider, an admin, or a disabled kill switch comes back `metered: false`,
 * and finalize/release are then no-ops. Nothing here special-cases that.
 *
 * Units, per rule 37 item 17:
 *  - OPENAI (gpt-transcribe), GROQ (whisper-large-v3-turbo), LOCAL and Gemini's dedicated
 *    `gemini-transcribe-1` are priced per SECOND of input audio. The hold is sized on a
 *    worst-case clip length from the byte size; the finalize carries the measured duration.
 *  - Every other GEMINI row (a chat model) is priced per TOKEN. The hold is sized on 32 audio
 *    tokens/s plus the instruction; the finalize carries `usageMetadata`.
 *
 * Never logs a balance: rule 37 item 4 forbids a balance beside a user id, and
 * the reservation id is what an operator needs to find the ledger rows.
 */
@Injectable()
export class TranscriptionMeterManager {
  private readonly logger = new Logger(TranscriptionMeterManager.name);

  constructor(private readonly payg: PaygMeter) {}

  /**
   * Takes the hold for one attempt, or says why not. NEVER throws for a credit
   * reason: a 402, a clamped hold, an unreachable meter and an unpriced model
   * all come back as `REFUSED`, so the candidate loop cannot read them as a
   * provider failure and fall through to a second paid provider.
   */
  async reserve(input: TranscriptionMeterInput): Promise<TranscriptionReserveOutcome> {
    const surface = input.surface ?? PaygSurface.TRANSCRIPTION;
    const requestId = transcriptionRequestId(
      input.fileId,
      input.provider,
      input.requestScope,
      input.providerAttempt,
      surface === PaygSurface.TRANSCRIPTION_READ
        ? TRANSCRIPTION_READ_PAYG_REQUEST_ID_PREFIX
        : undefined,
    );
    const seconds = holdAudioSeconds(input.sizeBytes, input.audioSeconds);
    const perSecond = isPerSecondPricedProvider(input.provider, input.model);
    const promptTokens = perSecond ? 0 : estimateGeminiPromptTokens(seconds);

    let meterHold: TranscriptionMeterHold;
    try {
      const hold = await this.payg.reserve({
        userId: input.userId,
        requestId,
        provider: input.provider,
        model: input.model,
        surface,
        // An attachment's id names its stored transcript, so a rerun after a lost save is paid once. A
        // stateless read has a new id each time.
        ...(surface === PaygSurface.TRANSCRIPTION ? { oncePerRequestId: true } : {}),
        promptTokens,
        cachedPromptTokens: 0,
        ...(perSecond ? {} : { audioPromptTokens: estimateGeminiAudioTokens(seconds) }),
        requestedMaxOutputTokens: perSecond
          ? TRANSCRIPTION_PAYG_UNIT_PRICED_OUTPUT_TOKENS
          : estimateTranscriptOutputTokens(seconds),
        // Per-second rows are held on the EXPECTED seconds. A token-priced row
        // has no audio column, so the seconds would add nothing there.
        ...(perSecond ? { audioSeconds: seconds } : {}),
      });
      meterHold = {
        hold,
        provider: input.provider,
        model: input.model,
        requestId,
        reservedAudioSeconds: seconds,
        ...(input.audioSeconds === undefined ? {} : { measuredAudioSeconds: input.audioSeconds }),
        reservedPromptTokens: promptTokens,
        surface,
      };
    } catch (error: unknown) {
      const code = isPaygCreditExhaustedError(error)
        ? transcriptionRefusalCode(error.errorCode)
        : TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE;
      // No price for this model: nothing was held and nothing is owed, so the walk may try the next vendor.
      const isUnpriced =
        isPaygCreditExhaustedError(error) &&
        error.errorCode === BillingErrorCode.PAYG_MODEL_UNPRICED;
      this.logger.warn(
        `reserve: refused fileId=${input.fileId} requestId=${requestId} surface=${surface} outcome=${code} unpriced=${String(isUnpriced)}`,
      );
      return {
        status: TranscriptionReserveStatus.REFUSED,
        ...transcriptionRefusal(
          code,
          isPaygCreditExhaustedError(error) ? error.errorCode : undefined,
        ),
        ...(isUnpriced ? { isUnpriced } : {}),
      };
    }

    if (meterHold.hold.clamped) {
      // A clamped hold means the balance cannot cover the whole clip. A
      // transcript cut off mid-recording is worse than none (rule 37 item 16:
      // a clamp must be visible), so the hold goes back and the user is told.
      await this.payg.release(meterHold.hold, 'CANCELLED');
      this.logger.warn(
        `reserve: clamped fileId=${input.fileId} reservationId=${String(meterHold.hold.reservationId)} surface=${surface} outcome=${TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT}`,
      );
      return {
        status: TranscriptionReserveStatus.REFUSED,
        ...transcriptionRefusal(TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT),
      };
    }

    this.logger.log(
      `reserve: held fileId=${input.fileId} requestId=${requestId} reservationId=${String(meterHold.hold.reservationId)} surface=${surface} metered=${String(meterHold.hold.metered)}`,
    );
    return { status: TranscriptionReserveStatus.HELD, meterHold };
  }

  /** Settles the hold on what the provider measured. Never throws (PaygMeter swallows). */
  async finalize(
    meterHold: TranscriptionMeterHold,
    result: TranscriptionProviderResult,
  ): Promise<void> {
    const { hold } = meterHold;
    if (isPerSecondPricedProvider(meterHold.provider, meterHold.model)) {
      // Never the reserved worst case: that sized the hold, it is not what the audio measured.
      const audioSeconds = settledAudioSeconds(result, meterHold.measuredAudioSeconds);
      if (audioSeconds === undefined) {
        await this.payg.release(hold, 'PROVIDER_ERROR');
        this.logger.warn(
          `finalize: requestId=${meterHold.requestId} reservationId=${String(hold.reservationId)} surface=${meterHold.surface} outcome=RELEASED reason=NO_MEASURED_LENGTH provider=${meterHold.provider} model=${meterHold.model}`,
        );
        return;
      }
      await this.payg.finalize(
        hold,
        { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
        { toolCalls: 0, audioSeconds },
      );
      this.logFinalize(meterHold, `audioSeconds=${String(audioSeconds)}`);
      return;
    }
    const usage = measuredTokenUsage(result, meterHold.reservedPromptTokens);
    await this.payg.finalize(hold, usage, { toolCalls: 0 });
    this.logFinalize(
      meterHold,
      `promptTokens=${String(usage.promptTokens)} completionTokens=${String(usage.completionTokens)}`,
    );
  }

  /** Gives the hold back: the user got no transcript. Idempotent on the auth side. */
  async release(meterHold: TranscriptionMeterHold, error: unknown): Promise<void> {
    const reason = transcriptionReleaseReason(error);
    await this.payg.release(meterHold.hold, reason);
    // The wallet knows three reasons; the log names what really happened to an answered call.
    const logged =
      error instanceof TranscriptionResponseError ? unusableReasonOf(error.issue) : reason;
    this.logger.warn(
      `release: requestId=${meterHold.requestId} reservationId=${String(meterHold.hold.reservationId)} surface=${meterHold.surface} outcome=RELEASED reason=${logged}`,
    );
  }

  /**
   * Gives the hold back because the USER cancelled before the vendor answered (a video cancel). Reason
   * `CANCELLED`. An answer the vendor already gave is NOT released through here: it is finalized on what it
   * measured (`finalize`), because the vendor billed it.
   */
  async releaseCancelled(meterHold: TranscriptionMeterHold): Promise<void> {
    await this.payg.release(meterHold.hold, 'CANCELLED');
    this.logger.warn(
      `release: requestId=${meterHold.requestId} reservationId=${String(meterHold.hold.reservationId)} surface=${meterHold.surface} outcome=RELEASED reason=CANCELLED`,
    );
  }

  private logFinalize(meterHold: TranscriptionMeterHold, measured: string): void {
    this.logger.log(
      `finalize: requestId=${meterHold.requestId} reservationId=${String(meterHold.hold.reservationId)} surface=${meterHold.surface} outcome=FINALIZED ${measured}`,
    );
  }
}
