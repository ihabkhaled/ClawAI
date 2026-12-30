import { randomUUID } from 'node:crypto';

import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import type { PaygHold } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';
import { estimateTextTokens } from '@claw/shared-utilities';

import { FileDeliveryMode } from '../../../common/enums/file-delivery-mode.enum';
import { HelperExecutionKind } from '../../../common/enums/helper-execution-kind.enum';
import { MediaCapabilityState } from '../../../common/enums/media-capability-state.enum';
import { VisionHelperOutcome } from '../../../common/enums/vision-helper-outcome.enum';
import { BusinessException } from '../../../common/errors';
import { MessageRole } from '../../../generated/prisma';
import { ChatMediaMetricsService } from '../../metrics/services/chat-media-metrics.service';
import { ModelCapabilityClient } from '../clients/model-capability.client';
import { VisionHelperCandidatesClient } from '../clients/vision-helper-candidates.client';
import { PAYG_WORKFLOW_VISION_HELPER } from '../constants/payg.constants';
import { HELPER_VISION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import {
  VISION_HELPER_IMAGE_PROMPT_TOKENS,
  VISION_HELPER_MAX_IMAGES_PER_TURN,
  VISION_HELPER_RESULT_CACHE_MAX_ENTRIES,
  VISION_HELPER_RESULT_TTL_MS,
  VISION_HELPER_SYSTEM_PROMPT,
  VISION_HELPER_USER_PROMPT,
} from '../constants/vision-helper.constants';
import { AccessControlService } from '../services/access-control.service';
import { DerivedImageDescriptionStore } from '../services/derived-image-description-store.service';
import type {
  AttachmentDeliveryDecision,
  AttachmentDeliveryPlan,
} from '../types/attachment-delivery.types';
import type { AssembledContext, FileContentResponse } from '../types/context.types';
import type {
  DerivedImageObservation,
  VideoFrameDescriptionBatch,
  VisionHelperAttemptInput,
  VisionHelperAttemptResult,
  VisionHelperCacheEntry,
  VisionHelperCandidate,
  VisionHelperInvoker,
  VisionHelperResult,
  VisionHelperTarget,
} from '../types/vision-helper.types';
import type { VideoFrameImage } from '../types/video-delivery.types';
import { videoFrameAsImageFile } from '../utilities/video-context.utility';
import { raceDeadline } from '../utilities/deadline.utility';
import { normalizePaygProvider } from '../utilities/payg-metering.utility';
import {
  applyVisionHelperResults,
  blindImageDecisions,
  fitLaneFileShare,
  isImageRejectionError,
  markHelperVisionNotOnPlan,
  toVisionHelperCandidates,
  visionHelperRequestId,
} from '../utilities/vision-helper.utility';

/**
 * Helper vision (ADR-120 batch 5). When a lane's model cannot see and an image
 * is attached, the admin's VISION_HELPER model describes the image and the lane
 * receives DERIVED OBSERVATIONS instead of the bare OCR note. The lane's own
 * model stays the conversational model; the helper is never substituted for it.
 *
 * Metering: this manager RESERVES (`PaygSurface.VISION_HELPER`) and hands the
 * hold to the execution chokepoint (`callProvider`), which sends
 * `hold.maxOutputTokens`, finalizes on measured usage and releases on a throw.
 *
 * One description per (user, turn, image): every compare lane, the judge and
 * the critic of the turn share it — one paid call, one hold. A credit refusal
 * or a timeout ends the candidate walk; a failure or an image rejection
 * released its hold and moves to the next candidate under a distinct key.
 */
@Injectable()
export class VisionHelperManager {
  private readonly logger = new Logger(VisionHelperManager.name);
  private readonly results = new Map<string, VisionHelperCacheEntry>();

  constructor(
    private readonly candidatesClient: VisionHelperCandidatesClient,
    private readonly capabilities: ModelCapabilityClient,
    private readonly accessControl: AccessControlService,
    // Optional so hand-built specs keep their shape; the global MetricsModule provides it.
    @Optional() private readonly metrics?: ChatMediaMetricsService,
    // Optional for the same reason. Absent → a description lives for its turn only.
    @Optional() private readonly descriptions?: DerivedImageDescriptionStore,
  ) {}

  /** The lane's context with its blind images described, or unchanged when there is nothing to do. */
  async upgradeContext(
    context: AssembledContext,
    invoke: VisionHelperInvoker,
  ): Promise<AssembledContext> {
    const plan = context.attachmentDelivery;
    if (plan === undefined || !this.mayDescribeImages(context, plan)) {
      return context;
    }
    const { blind, remembered } = this.splitBlindImages(context, plan);
    if (blind.length === 0 && remembered.length === 0) {
      return context;
    }
    // Paid feature (ADR-122). Checked here, low in the turn, so a free plan's
    // ordinary chat is never refused — it simply keeps OCR + the honest note,
    // with no paid call and no hold.
    const gated = blind.length > 0;
    const onPlan = gated ? await this.helperVisionOnPlan(context.userId) : true;
    if (onPlan !== true) {
      return onPlan === false
        ? { ...context, attachmentDelivery: markHelperVisionNotOnPlan(plan) }
        : context;
    }
    const candidates = gated ? await this.eligibleCandidates(context) : [];
    if (gated && candidates.length === 0) {
      // No helper configured or reachable: today's OCR + honest note.
      return context;
    }
    const described = blind.slice(0, VISION_HELPER_MAX_IMAGES_PER_TURN);
    const turnKey = context.turnId ?? randomUUID();
    const fresh = await Promise.all(
      described.map(async (decision): Promise<VisionHelperResult> => {
        const image = context.fileContents.find((candidate) => candidate.id === decision.fileId);
        return image === undefined
          ? { fileId: decision.fileId, outcome: VisionHelperOutcome.FAILED, executions: [] }
          : this.describeOnce(
              context,
              turnKey,
              { kind: HelperExecutionKind.VISION, fileId: decision.fileId, image },
              candidates,
              invoke,
            );
      }),
    );
    const results = [...remembered, ...fresh];
    const fit = fitLaneFileShare(
      context,
      results.flatMap((result) => (result.observation === undefined ? [] : [result.observation])),
    );
    const upgraded = applyVisionHelperResults(
      plan,
      results,
      blind.slice(VISION_HELPER_MAX_IMAGES_PER_TURN).map((decision) => decision.fileId),
      fit.derivedImages,
    );
    // The plan counted these as OMITTED_NO_VISION; the upgrade is counted on its own.
    for (const decision of upgraded.decisions) {
      if (decision.mode === FileDeliveryMode.DERIVED_IMAGE_TEXT) {
        this.metrics?.recordAttachmentDelivery(decision.mode);
      }
    }
    return { ...context, fileContents: fit.fileContents, attachmentDelivery: upgraded };
  }

  private mayDescribeImages(context: AssembledContext, plan: AttachmentDeliveryPlan): boolean {
    return (
      plan.derivedImages === undefined &&
      context.visionHelperCall !== true &&
      context.userId.length > 0
    );
  }

  /**
   * This turn's blind images, and the descriptions already written for earlier ones. Images carried
   * from an earlier turn are only ever REUSED: from the in-memory store, else from the copy saved on
   * the answer that first used it (the store is per replica and short-lived). Paying the helper again
   * for every older image on every follow-up is not acceptable, so a miss in both keeps OCR + the
   * honest note.
   */
  private splitBlindImages(
    context: AssembledContext,
    plan: AttachmentDeliveryPlan,
  ): { blind: AttachmentDeliveryDecision[]; remembered: VisionHelperResult[] } {
    const allBlind = blindImageDecisions(plan);
    const earlierIds = new Set(context.earlierFileIds ?? []);
    const remembered = allBlind.flatMap((decision): VisionHelperResult[] => {
      const observation = earlierIds.has(decision.fileId)
        ? this.earlierDescription(context, decision.fileId)
        : undefined;
      return observation === undefined
        ? []
        : [
            {
              fileId: decision.fileId,
              outcome: VisionHelperOutcome.SUCCEEDED,
              observation,
              executions: [],
            },
          ];
    });
    return { blind: allBlind.filter((decision) => !earlierIds.has(decision.fileId)), remembered };
  }

  private earlierDescription(
    context: AssembledContext,
    fileId: string,
  ): DerivedImageObservation | undefined {
    return (
      this.descriptions?.get(context.userId, fileId) ??
      context.rememberedImages?.find((image) => image.fileId === fileId)
    );
  }

  /**
   * Describes a video's sampled frames for a lane that cannot see (multimodal
   * batch 8). The same plan gate (ADR-122), candidates, metering and per-turn
   * sharing as an image: each frame is one helper image, described once per
   * (user, turn, frame) whatever the number of lanes, and recorded as a
   * `VIDEO_FRAME` execution against the video's id with its timestamp.
   *
   * The frames are LOADED only once the plan and a helper candidate allow a
   * description, so a free plan's text-only lane never makes file-service
   * decode frames it could not use. The loader decides how many frames (the
   * caller spends `VISION_HELPER_MAX_VIDEO_FRAMES_PER_TURN`).
   */
  async describeVideoFrames(
    context: AssembledContext,
    video: FileContentResponse,
    loadFrames: () => Promise<readonly VideoFrameImage[]>,
    invoke: VisionHelperInvoker,
  ): Promise<VideoFrameDescriptionBatch> {
    const none = { helperAvailable: false, framesLoaded: false, results: [] };
    if (context.visionHelperCall === true || context.userId.length === 0) {
      return { onPlan: null, ...none };
    }
    const onPlan = await this.helperVisionOnPlan(context.userId);
    if (onPlan !== true) {
      return { onPlan, ...none };
    }
    const candidates = await this.eligibleCandidates(context);
    if (candidates.length === 0) {
      return { onPlan, ...none };
    }
    const frames = await loadFrames();
    if (frames.length === 0) {
      return { onPlan, helperAvailable: true, framesLoaded: false, results: [] };
    }
    const turnKey = context.turnId ?? randomUUID();
    const results = await Promise.all(
      frames.map(async (frame) =>
        this.describeOnce(
          context,
          turnKey,
          {
            kind: HelperExecutionKind.VIDEO_FRAME,
            fileId: video.id,
            image: videoFrameAsImageFile(video, frame),
            timestampMs: frame.timestampMs,
          },
          candidates,
          invoke,
        ),
      ),
    );
    return { onPlan, helperAvailable: true, framesLoaded: true, results };
  }

  /**
   * Whether the plan includes helper vision; null when entitlements could not
   * be read. Null fails closed to the free path (no helper, no hold) without
   * labelling the image "not on your plan" — an outage is not the plan's doing
   * — and without breaking the turn.
   */
  private async helperVisionOnPlan(userId: string): Promise<boolean | null> {
    try {
      return await this.accessControl.hasPlanFeatureFor(userId, HELPER_VISION_PLAN_FEATURE);
    } catch (error: unknown) {
      this.logger.warn(
        `helperVisionOnPlan: entitlements unavailable, skipping helper user=${userId} — ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    }
  }

  /** Admin candidates the catalog says can SEE, local-only when the turn requires it. */
  private async eligibleCandidates(context: AssembledContext): Promise<VisionHelperCandidate[]> {
    const wire = await this.candidatesClient.resolve();
    const mapped = toVisionHelperCandidates(wire, context.mediaLocalOnly === true);
    const checked = await Promise.all(
      mapped.map(async (candidate) => {
        const capabilities = await this.capabilities.resolve(candidate.provider, candidate.model);
        return capabilities.vision === MediaCapabilityState.SUPPORTED ? candidate : null;
      }),
    );
    return checked.filter((candidate): candidate is VisionHelperCandidate => candidate !== null);
  }

  /** The turn's one description of this image (or frame), computed on first use. */
  private async describeOnce(
    context: AssembledContext,
    turnKey: string,
    target: VisionHelperTarget,
    candidates: readonly VisionHelperCandidate[],
    invoke: VisionHelperInvoker,
  ): Promise<VisionHelperResult> {
    const now = Date.now();
    this.evict(now);
    const fileId = target.image.id;
    const key = `${context.userId}:${turnKey}:${fileId}`;
    const hit = this.results.get(key);
    if (hit !== undefined) {
      return hit.result;
    }
    // A follow-up turn reuses what the helper already wrote about this image
    // (ADR-152): no second paid call, and the same description the user saw.
    const remembered =
      target.kind === HelperExecutionKind.VISION
        ? this.descriptions?.get(context.userId, fileId, now)
        : undefined;
    const result: Promise<VisionHelperResult> =
      remembered === undefined
        ? this.walk(context, turnKey, target, candidates, invoke)
            .then((walked) => this.remember(context.userId, target, walked))
            .catch((): VisionHelperResult => ({
              fileId,
              outcome: VisionHelperOutcome.FAILED,
              executions: [],
            }))
        : Promise.resolve({
            fileId,
            outcome: VisionHelperOutcome.SUCCEEDED,
            observation: remembered,
            executions: [],
          });
    this.results.set(key, { result, expiresAt: now + VISION_HELPER_RESULT_TTL_MS });
    return result;
  }

  /** Keeps a successful image description for later turns; passes the result through. */
  private remember(
    userId: string,
    target: VisionHelperTarget,
    result: VisionHelperResult,
  ): VisionHelperResult {
    if (target.kind === HelperExecutionKind.VISION && result.observation !== undefined) {
      this.descriptions?.set(userId, result.observation);
    }
    return result;
  }

  private async walk(
    context: AssembledContext,
    turnKey: string,
    target: VisionHelperTarget,
    candidates: readonly VisionHelperCandidate[],
    invoke: VisionHelperInvoker,
  ): Promise<VisionHelperResult> {
    const file = target.image;
    const fileId = file.id;
    const imageContext = this.helperContext(context, file);
    const executions: VisionHelperResult['executions'] = [];
    if (imageContext === null) {
      return { fileId, outcome: VisionHelperOutcome.FAILED, executions };
    }
    for (const [index, candidate] of candidates.entries()) {
      const attempt = await this.attempt({
        context,
        imageContext,
        fileId,
        target,
        candidate,
        requestId: visionHelperRequestId(turnKey, fileId, index),
        invoke,
      });
      executions.push(attempt.execution);
      if (attempt.outcome === VisionHelperOutcome.SUCCEEDED && attempt.text !== undefined) {
        const observation = {
          fileId,
          filename: file.filename,
          helperProvider: candidate.provider,
          helperModel: candidate.model,
          text: attempt.text,
        };
        return { fileId, outcome: attempt.outcome, observation, executions };
      }
      if (
        attempt.outcome === VisionHelperOutcome.REFUSED ||
        attempt.outcome === VisionHelperOutcome.TIMED_OUT
      ) {
        return { fileId, outcome: attempt.outcome, executions };
      }
    }
    return {
      fileId,
      outcome: executions.at(-1)?.outcome ?? VisionHelperOutcome.FAILED,
      executions,
    };
  }

  /** reserve → call through the chokepoint (which finalizes / releases) → classify. */
  private async attempt(input: VisionHelperAttemptInput): Promise<VisionHelperAttemptResult> {
    const started = Date.now();
    const hold = await this.reserve(input);
    if (hold === null) {
      return this.finish(input, started, VisionHelperOutcome.REFUSED);
    }
    if (hold.clamped) {
      // A shortened description of an image reads as the image having less in
      // it. Treated as a refusal (rule 37 item 18), and the money goes back.
      await this.accessControl.releaseCredit(hold, 'CANCELLED');
      return this.finish(input, started, VisionHelperOutcome.REFUSED);
    }
    try {
      const raced = await raceDeadline(
        input.invoke({
          provider: input.candidate.provider,
          model: input.candidate.model,
          context: input.imageContext,
          hold,
          requestId: input.requestId,
        }),
        input.candidate.timeoutMs,
      );
      if (raced.timedOut) {
        return this.finish(input, started, VisionHelperOutcome.TIMED_OUT);
      }
      const text = raced.value.content.trim();
      return text.length > 0
        ? this.finish(input, started, VisionHelperOutcome.SUCCEEDED, text)
        : this.finish(input, started, VisionHelperOutcome.FAILED);
    } catch (error: unknown) {
      return this.finish(input, started, this.classifyFailure(error));
    }
  }

  /** The hold, or null when the meter refused or could not be asked (fails closed). */
  private async reserve(input: VisionHelperAttemptInput): Promise<PaygHold | null> {
    try {
      return await this.accessControl.reserveCredit({
        userId: input.context.userId,
        requestId: input.requestId,
        provider: normalizePaygProvider(input.candidate.provider),
        model: input.candidate.model,
        surface: PaygSurface.VISION_HELPER,
        workflow: PAYG_WORKFLOW_VISION_HELPER,
        promptTokens:
          estimateTextTokens(VISION_HELPER_SYSTEM_PROMPT) + VISION_HELPER_IMAGE_PROMPT_TOKENS,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: input.candidate.maxTokens,
      });
    } catch (error: unknown) {
      this.logger.warn(`reserve: vision helper hold refused — ${(error as Error).message}`);
      return null;
    }
  }

  private classifyFailure(error: unknown): VisionHelperOutcome {
    if (error instanceof BusinessException && error.getStatus() === HttpStatus.PAYMENT_REQUIRED) {
      return VisionHelperOutcome.REFUSED;
    }
    return isImageRejectionError(error)
      ? VisionHelperOutcome.REJECTED_IMAGE
      : VisionHelperOutcome.FAILED;
  }

  /** Records and logs one attempt. Content-free: no image, no observations. */
  private finish(
    input: VisionHelperAttemptInput,
    started: number,
    outcome: VisionHelperOutcome,
    text?: string,
  ): VisionHelperAttemptResult {
    const execution = {
      kind: input.target.kind,
      provider: input.candidate.provider,
      model: input.candidate.model,
      fileId: input.target.fileId,
      latencyMs: Date.now() - started,
      outcome,
      ...(input.target.timestampMs === undefined ? {} : { timestampMs: input.target.timestampMs }),
    };
    this.logger.log(`visionHelper ${JSON.stringify(execution)}`);
    this.metrics?.recordVisionHelper(outcome);
    return text === undefined ? { outcome, execution } : { outcome, text, execution };
  }

  /**
   * The helper's own call: the fixed instruction, one user turn and ONLY this
   * image. No memories, packs, research or history — the helper describes, it
   * never answers, and nothing of the conversation reaches a second provider.
   */
  private helperContext(
    context: AssembledContext,
    file: FileContentResponse,
  ): AssembledContext | null {
    const template = context.threadMessages.at(-1);
    if (template === undefined) {
      return null;
    }
    // No lane deadline: one description is shared by every lane of the turn, so one lane timing out must not
    // abort it for the others.
    const {
      attachmentDelivery: _plan,
      toolTurns: _turns,
      callAbortSignal: _deadline,
      ...base
    } = context;
    return {
      ...base,
      systemPrompt: VISION_HELPER_SYSTEM_PROMPT,
      threadMessages: [
        {
          ...template,
          id: `vision-helper-${file.id}`,
          role: MessageRole.USER,
          content: VISION_HELPER_USER_PROMPT.replace('{FILENAME}', file.filename),
          metadata: null,
        },
      ],
      memories: [],
      contextPackItems: [],
      fileContents: [file],
      workspaceCitations: [],
      researchEvidence: [],
      researchRunId: null,
      researchWarnings: [],
      researchRequested: false,
      researchToolsUsed: [],
      researchGroundingInjected: false,
      crossThread: {
        ...context.crossThread,
        selections: [],
        usedThreadIds: [],
        estimatedTokens: 0,
      },
      visionHelperCall: true,
      // The helper's words are not the answer, so they are never previewed.
      answerPreview: undefined,
    };
  }

  private evict(now: number): void {
    for (const [key, entry] of this.results) {
      if (entry.expiresAt <= now || this.results.size > VISION_HELPER_RESULT_CACHE_MAX_ENTRIES) {
        this.results.delete(key);
      }
    }
  }
}
