import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightEstimateResponse,
  type HighlightModelAdmissionView,
  type HighlightModelEligibilityResponse,
  type HighlightModelRef,
  type HighlightPolicyAddedSwitches,
  type HighlightPolicyConfig,
} from '@claw/shared-types';

import {
  HIGHLIGHT_ESTIMATE_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_SOURCE_PROBE_PORT,
  HIGHLIGHT_UPLOAD_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import {
  HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS,
  HIGHLIGHT_USER_NOTE_MAX_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import { requireHighlightYoutubeDownload } from '../../contracts/utilities/highlight-youtube-download.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { highlightTokenGateError } from '../../contracts/utilities/highlight-token-room.utility';
import { highlightResultRetentionHours } from '../../contracts/utilities/highlight-result-retention.utility';
import type { EstimatePort } from '../../contracts/ports/highlight-estimate.port';
import type { ModelGatewayPort } from '../../contracts/ports/highlight-model-gateway.port';
import type { SourceProbePort } from '../../contracts/ports/highlight-source-probe.port';
import type { HighlightUploadPort } from '../../contracts/ports/highlight-upload.port';
import type { HighlightProbeClaims } from '../../contracts/types/highlight-media.types';
import { HIGHLIGHT_STORED_TITLE_MAX_CHARS } from '../constants/highlight-job.constants';
import type {
  HighlightCallerPlan,
  HighlightEstimateBody,
  HighlightQuote,
} from '../types/highlight-job-requests.types';
import {
  alignHighlightAdmissions,
  highlightPicksShapeError,
} from '../utilities/highlight-picks.utility';
import { highlightSettingsError } from '../utilities/highlight-settings.utility';
import { cleanHighlightLine } from '../utilities/highlight-text.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';

/**
 * Checks a request (signed probe, settings, picks) and prices it through the estimate port. Both
 * `POST /highlights/estimates` and job creation use it, so they can never disagree. The probe, the
 * picks' admission and the price belong to other packages; with one of them missing the feature is
 * simply not available.
 */
@Injectable()
export class HighlightQuoteService {
  constructor(
    private readonly access: HighlightAccessService,
    @Optional()
    @Inject(HIGHLIGHT_SOURCE_PROBE_PORT)
    private readonly probes?: SourceProbePort,
    @Optional()
    @Inject(HIGHLIGHT_MODEL_GATEWAY_PORT)
    private readonly models?: ModelGatewayPort,
    @Optional()
    @Inject(HIGHLIGHT_ESTIMATE_PORT)
    private readonly estimates?: EstimatePort,
    @Optional()
    @Inject(HIGHLIGHT_UPLOAD_PORT)
    private readonly uploads?: HighlightUploadPort,
  ) {}

  /** `POST /highlights/estimates`: new work, so it needs access. A refused pick is listed. */
  async estimate(userId: string, body: HighlightEstimateBody): Promise<HighlightEstimateResponse> {
    const caller = await this.access.requireNewWork(userId);
    // An empty day is told now, not after the whole wizard (ADR-257).
    const tokenRefusal = highlightTokenGateError(caller);
    if (tokenRefusal !== null) throw new HighlightError(tokenRefusal);
    const active = caller.policy;
    const quote = await this.quote(userId, body, caller);
    return {
      lowMicroUsd: Number(quote.estimate.lowMicroUsd),
      highMicroUsd: Number(quote.estimate.highMicroUsd),
      policyVersion: active.version,
      defaultApprovedMaxMicroUsd: active.config.defaultApprovedMaxMicroUsd,
      maxApprovedMaxMicroUsd: active.config.maxApprovedMaxMicroUsd,
      sourceMinutes: quote.estimate.sourceMinutes,
      renditionCount: quote.estimate.renditionCount,
      dailyTokensEstimate: quote.estimate.dailyTokens,
      models: quote.admissions,
      modelsPaidByClawAi: isHighlightPlatformPaidPlan(caller.planSlug),
      // The job is pinned to this version, so this is the download time it will get.
      resultRetentionHours: highlightResultRetentionHours(active.config),
    };
  }

  /**
   * `POST /highlights/models/eligibility`, for the model picker: the same admission the estimate and
   * the create call run, so the picker offers nothing they would refuse. New work.
   */
  async eligibility(
    userId: string,
    models: readonly HighlightModelRef[],
  ): Promise<HighlightModelEligibilityResponse> {
    await this.access.requireNewWork(userId);
    return { models: await this.admit(userId, models) };
  }

  async quote(
    userId: string,
    body: HighlightEstimateBody,
    caller: HighlightCallerPlan,
  ): Promise<HighlightQuote> {
    const { config } = caller.policy;
    const claims = this.claims(userId, body.probeToken);
    await this.checkSource(userId, claims, config);
    const settings = {
      ...body.settings,
      userNote: cleanHighlightLine(body.settings.userNote, HIGHLIGHT_USER_NOTE_MAX_CHARS),
      styleInstructions: cleanHighlightLine(
        body.settings.styleInstructions,
        HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS,
      ),
    };
    const invalid =
      highlightSettingsError({
        settings,
        config,
        plan: caller.plan,
        sourceDurationMs: claims.durationMs,
      }) ?? highlightPicksShapeError(body.models, config, caller.planSlug);
    if (invalid !== null) throw new HighlightError(invalid);
    const admissions = await this.admit(userId, body.models);
    const estimate = await this.required(this.estimates).estimate({
      userId,
      planSlug: caller.planSlug ?? '',
      policy: config,
      sourceDurationMs: claims.durationMs,
      clipCount: settings.clipCount,
      aspect: settings.aspect,
      picks: admissions,
      clipMinMs: settings.clipMinMs,
      clipMaxMs: settings.clipMaxMs,
    });
    return { claims, settings, admissions, estimate };
  }

  /**
   * A link's platform must not be denied. An uploaded file has no platform: the switch for files
   * must still be on (the policy may have changed since the upload) and the file must still be the
   * caller's, checked and not taken by a job (ADR-254).
   */
  private async checkSource(
    userId: string,
    claims: HighlightProbeClaims,
    config: HighlightPolicyConfig & HighlightPolicyAddedSwitches,
  ): Promise<void> {
    if (claims.upload === undefined) {
      if (config.deniedPlatforms.includes(claims.platform)) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
      }
      requireHighlightYoutubeDownload(config, claims.watchUrl);
      return;
    }
    if (config.fileSourceEnabled === false) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED);
    }
    const usable = await this.required(this.uploads).isUsable(userId, claims.upload.uploadId);
    if (!usable) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_PROBE_TOKEN_INVALID);
  }

  private claims(userId: string, token: string): HighlightProbeClaims {
    const claims = this.required(this.probes).readProbeToken(token, userId);
    // The port binds the token to the user; the second check costs nothing and fails closed.
    if (claims?.userId !== userId || claims.expiresAt.getTime() <= Date.now()) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_PROBE_TOKEN_INVALID);
    }
    return {
      ...claims,
      title: cleanHighlightLine(claims.title, HIGHLIGHT_STORED_TITLE_MAX_CHARS),
    };
  }

  private async admit(
    userId: string,
    picks: readonly HighlightModelRef[],
  ): Promise<HighlightModelAdmissionView[]> {
    const answered = await this.required(this.models).admitPicks(userId, picks);
    const aligned = alignHighlightAdmissions(picks, answered);
    if (aligned === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_MODELS_INVALID);
    return aligned;
  }

  private required<TPort>(port: TPort | undefined): TPort {
    if (port === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED);
    }
    return port;
  }
}
