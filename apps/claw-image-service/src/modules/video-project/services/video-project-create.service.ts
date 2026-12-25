import { HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { VideoProjectStatus, type VideoShot } from '../../../generated/prisma';
import { needsStartPress } from '../../video-quote/utilities/video-quote-view.utility';
import {
  MICRO_PER_CENT,
  PREFLIGHT_SHOT_REF,
  UNIT_MUSIC_REF,
  UNIT_VOICE_REF,
  VIDEO_CLOCK,
  VIDEO_COMPOSE_PORT,
  VIDEO_MONEY_PORT,
  VIDEO_MUSIC_PORT,
  VIDEO_PROJECT_ERRORS,
  VIDEO_PROJECT_STORE,
  VIDEO_SETTINGS,
  VIDEO_VOICE_PORT,
} from '../constants/video-project-runtime.constants';
import type {
  BuiltPlan,
  CreateRefused,
  CreateResult,
  CreateVideoRequest,
  FilmedBoard,
  PayerRefusalInput,
  PricedVideo,
  SaveProjectInput,
  StoredVideoPlan,
  VideoAdmitRequest,
  VideoAudioUnits,
  VideoExtras,
  VideoPreflightAnswer,
  VideoPreflightRequest,
  VideoStartRequest,
} from '../types/video-project-plan.types';
import type {
  VideoProjectSettings,
  VideoSettingsReader,
} from '../types/video-project-settings.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type { VideoProjectView } from '../types/video-project-view.types';
import type {
  ComposePort,
  MoneyQuote,
  MusicMakerPort,
  VideoAccount,
  VideoMoneyPort,
  VideoUnits,
  VoiceMakerPort,
} from '../types/video-ports.types';
import {
  earlyRefusal,
  isReusable,
  newProjectData,
  pricedUnits,
  quotedRows,
  refuse,
  retryPictureCap,
  reusedByKey,
  textsOf,
  withoutSpokenLines,
} from '../utilities/video-project-create.utility';
import { ladderFor, rungPriceKey } from '../utilities/video-project-ladder.utility';
import { addMinutes, startOfUtcDay, startOfUtcMonth } from '../utilities/video-project-day.utility';
import { buildPlan } from '../utilities/video-project-plan.utility';
import { canPayFor } from '../utilities/video-project-money.utility';
import { checkStoryboard } from '../utilities/video-project-storyboard.utility';
import { CONTENT_SAFETY_PORT } from '../../content-safety/constants/content-safety.constants';
import {
  ContentSafetyNoAnswerPolicy,
  ContentSafetySurface,
} from '../../content-safety/enums/content-safety.enums';
import type { ContentSafetyPort } from '../../content-safety/types/content-safety.types';
import { ImagePlanGateManager } from '../../image-generation/managers/image-plan-gate.manager';
import { VideoProjectLifecycleService } from './video-project-lifecycle.service';

/** Makes a project: checks the storyboard again, asks for the price, picks who pays, saves the draft, starts it when it is cheap. */
@Injectable()
export class VideoProjectCreateService {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_SETTINGS) private readonly settings: VideoSettingsReader,
    @Inject(VIDEO_MONEY_PORT) private readonly money: VideoMoneyPort,
    @Inject(VIDEO_COMPOSE_PORT) private readonly compose: ComposePort,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    private readonly lifecycle: VideoProjectLifecycleService,
    private readonly planGate: ImagePlanGateManager,
    @Inject(CONTENT_SAFETY_PORT) private readonly safety: ContentSafetyPort,
    @Optional() @Inject(VIDEO_VOICE_PORT) private readonly voiceMaker?: VoiceMakerPort,
    @Optional() @Inject(VIDEO_MUSIC_PORT) private readonly musicMaker?: MusicMakerPort,
  ) {}

  async create(request: CreateVideoRequest): Promise<CreateResult> {
    const settings = this.settings.read();
    const admitted = await this.admit(request, settings);
    if (!admitted.ok) return admitted;
    const planned = this.planOf(request, settings, admitted);
    if (!planned.ok) return planned;
    const bare = this.planOf(request, settings, { ...admitted, canBuy: false });
    if (!bare.ok) return bare;
    // Before any price, hold or vendor call.
    await this.assertContentAllowed(request, planned.built);
    return this.saveAffordable(
      {
        userId: request.userId,
        request,
        height: planned.height,
        built: planned.built,
        captions: request.captions,
        reuse: [],
      },
      bare.built,
    );
  }

  /** The project one create call made, if it made one; chat asks when that call got no answer. */
  async findByKey(userId: string, key: string): Promise<{ projectId?: string }> {
    const project = await this.store.findByKey(userId, key);
    return project === null ? {} : { projectId: project.id };
  }

  /**
   * Asked before a storyboard is written on the user's own model, so nobody pays for the plan of a video they do not
   * get. A refusal is judged on the least the video can cost (its clips). `ownWriter` is judged on the most (clips of
   * the longest length, voice and music): below it the admin planner writes, which costs the user nothing.
   */
  async preflight(request: VideoPreflightRequest): Promise<VideoPreflightAnswer> {
    const admitted = await this.admit(request, this.settings.read());
    if (!admitted.ok) return { refusal: admitted.refusal };
    const least = await this.payerCheck(request, {
      units: this.unitsOf(request, request.seconds, false),
      seconds: request.seconds,
    });
    if (least !== null) return { refusal: least.refusal };
    const most = await this.payerCheck(request, {
      units: this.unitsOf(request, request.longestSeconds, !admitted.silent),
      seconds: request.longestSeconds,
    });
    return { ownWriter: most === null };
  }

  /** What a video of this length would be priced on before a story exists. Pictures are dropped when unaffordable. */
  private unitsOf(request: VideoPreflightRequest, seconds: number, withAudio: boolean): VideoUnits {
    const settings = this.settings.read();
    const rung = request.look === 'FILMED' ? ladderFor(false)[0] : undefined;
    const height = Math.min(request.height ?? settings.defaultHeight, settings.maxHeight);
    return {
      shots:
        rung === undefined
          ? []
          : [
              {
                ref: PREFLIGHT_SHOT_REF,
                provider: rung.provider,
                priceKey: rungPriceKey(rung, height),
                seconds,
                references: 0,
              },
            ],
      pictures: [],
      ...(withAudio ? this.audioUnits(request, seconds) : { voice: null, music: null }),
    };
  }

  /** The voice at the most a story this long can say, and one song, each only when it can be made. */
  private audioUnits(request: VideoPreflightRequest, seconds: number): VideoAudioUnits {
    const characters = seconds * this.settings.read().director.maxSayCharsPerSecond;
    return {
      voice:
        request.voice && this.voiceMaker?.available() === true
          ? { ref: UNIT_VOICE_REF, characters }
          : null,
      music:
        request.music && this.musicMaker?.available() === true
          ? { ref: UNIT_MUSIC_REF, units: 1 }
          : null,
    };
  }

  private async payerCheck(
    request: VideoPreflightRequest,
    { units, seconds }: { units: VideoUnits; seconds: number },
  ): Promise<CreateRefused | null> {
    const priced = await this.price(request.userId, units);
    if (!priced.ok) return priced;
    const { quote, account } = priced;
    return this.payerRefusal({
      isFreeVideo: account.isFreePlan && request.look === 'DRAWN',
      isFreePlan: account.isFreePlan || account.filmedBlocked === true,
      account,
      look: request.look,
      seconds,
      priceMicro: quote.priceMicroUsd,
      userId: request.userId,
    });
  }

  /** The switch, the look, the engine, the account and its plan, in that order; nothing is priced yet. */
  private async admit(
    request: VideoAdmitRequest,
    settings: VideoProjectSettings,
  ): Promise<CreateRefused | { ok: true; silent: boolean; canBuy: boolean }> {
    const early = earlyRefusal(request, settings);
    if (early !== null) return early;
    if (!(await this.composeReady())) return refuse('NOT_AVAILABLE');
    await this.planGate.assertTrialLive(request.userId);
    const account = await this.accountOf(request.userId);
    if (account === null) return refuse('MONEY_UNAVAILABLE');
    // Rule: Free has no filmed video; every other plan needs the media plan feature, here and not only in chat.
    if ((account.isFreePlan || account.filmedBlocked === true) && request.look === 'FILMED') {
      return refuse('FREE_NOT_ALLOWED');
    }
    if (!account.isFreePlan) await this.planGate.assertCanGenerate(request.userId);
    return {
      ok: true,
      silent: account.isFreePlan && request.look === 'DRAWN',
      canBuy: account.canBuy,
    };
  }

  /** The checked storyboard turned into rows and units, or the refusal that says why it cannot be. */
  private planOf(
    request: CreateVideoRequest,
    settings: VideoProjectSettings,
    { silent, canBuy }: { silent: boolean; canBuy: boolean },
  ): CreateRefused | { ok: true; built: BuiltPlan; height: number } {
    const extras = this.extras(request, silent);
    const { voice } = extras;
    const board = voice ? request.storyboard : withoutSpokenLines(request.storyboard);
    const checked = checkStoryboard(board, {
      look: request.look,
      shape: request.shape,
      maxSeconds: settings.maxSeconds,
      settings,
      assetIds: request.assetIds ?? [],
      voice,
    });
    if (!checked.ok) {
      return refuse('INVALID_STORYBOARD', { issues: checked.issues.slice(0, 5).join('; ') });
    }
    const height = Math.min(request.height ?? settings.defaultHeight, settings.maxHeight);
    const built = buildPlan({
      look: request.look,
      best: request.bestQuality,
      board: checked.board,
      wantedHeight: height,
      ...extras,
      // Pictures cost credit, so an account that cannot buy gets the video without them, not a refusal.
      pictures: !silent && canBuy && settings.picturesEnabled ? settings.maxPicturesPerVideo : 0,
      language: request.language,
      ...(request.title === undefined ? {} : { title: request.title }),
    });
    return built.targetSeconds > settings.maxSeconds
      ? refuse('TOO_LONG', { max: settings.maxSeconds })
      : { ok: true, built, height };
  }

  /**
   * Rule 78 item 10: nothing is priced, held or sent to a vendor before the shared content gate has cleared the whole
   * story: the user's words, every scene, the narration, the on-screen text and the music prompt. A drawn video (also
   * the free one) passes the same gate. A refusal (422) or a silent judge (503) is thrown, with nothing charged.
   */
  private async assertContentAllowed(request: CreateVideoRequest, built: BuiltPlan): Promise<void> {
    const texts = [
      request.requestText,
      request.title,
      ...textsOf(built.plan.storyboard),
      built.plan.voiceText,
      built.plan.musicPrompt,
    ].filter((text): text is string => typeof text === 'string' && text.trim().length > 0);
    await this.safety.assertAllowed({
      surface: ContentSafetySurface.VIDEO_PROJECT,
      userId: request.userId,
      requestId: request.idempotencyKey,
      texts,
      onNoAnswer: ContentSafetyNoAnswerPolicy.REFUSE,
    });
  }

  /** What the account is, or null when auth-service cannot say (nothing is made then, nothing is guessed). */
  private async accountOf(userId: string): Promise<VideoAccount | null> {
    try {
      return await this.money.account(userId);
    } catch {
      return null;
    }
  }

  /** Whether the voice and the music this request asks for can be made at all (a maker is wired, priced and on). */
  private extras(request: CreateVideoRequest, silent: boolean): VideoExtras {
    return {
      voiceAsked: !silent && request.voice,
      voiceNotice: silent && request.voice ? 'voiceNotInFreeVideo' : undefined,
      voice: !silent && request.voice && this.voiceMaker?.available() === true,
      music: !silent && request.music && this.musicMaker?.available() === true,
    };
  }

  /** A new draft of the same video after a failure or a stop. Kept shots of the old one are reused and paid for only once. */
  async retry(userId: string, id: string): Promise<VideoProjectView> {
    const source = await this.lifecycle.require(userId, id);
    if (
      source.status !== VideoProjectStatus.FAILED &&
      source.status !== VideoProjectStatus.STOPPED
    ) {
      throw this.notRetryable();
    }
    return this.cloneOf(source, undefined);
  }

  /** A new draft that films only this scene again and reuses every other kept clip. */
  async retryShot(userId: string, id: string, sceneId: string): Promise<VideoProjectView> {
    const source = await this.lifecycle.require(userId, id);
    if (
      source.status === VideoProjectStatus.DRAFT ||
      source.status === VideoProjectStatus.QUEUED ||
      source.status === VideoProjectStatus.RUNNING
    ) {
      throw this.notRetryable();
    }
    const plan = source.spec as unknown as StoredVideoPlan;
    if (
      plan.look !== 'FILMED' ||
      !(plan.storyboard as FilmedBoard).shots.some((shot) => shot.id === sceneId)
    ) {
      throw this.notRetryable();
    }
    return this.cloneOf(source, sceneId);
  }

  private notRetryable(): BusinessException {
    return new BusinessException(
      'This video cannot be made again',
      VIDEO_PROJECT_ERRORS.NOT_RETRYABLE,
      HttpStatus.CONFLICT,
    );
  }

  private async cloneOf(
    source: VideoProjectWithShots,
    redoSceneId: string | undefined,
  ): Promise<VideoProjectView> {
    await this.planGate.assertTrialLive(source.userId);
    const account = await this.accountOf(source.userId);
    if (account !== null && !account.isFreePlan)
      await this.planGate.assertCanGenerate(source.userId);
    const reuse = this.reusableRows(source, redoSceneId);
    if (redoSceneId !== undefined && reuse.length === 0) {
      throw new BusinessException(
        'The other shots of this video are no longer kept',
        VIDEO_PROJECT_ERRORS.SHOTS_NOT_KEPT,
        HttpStatus.CONFLICT,
      );
    }
    const result = await this.saveAffordable(
      {
        userId: source.userId,
        request: undefined,
        height: source.height,
        built: this.retryPlan(
          source,
          retryPictureCap(source, account, this.settings.read().maxPicturesPerVideo),
        ),
        captions: source.captions,
        reuse,
        from: source,
      },
      this.retryPlan(source, 0),
    );
    if (!result.ok) {
      throw new BusinessException(
        'This video cannot be made again right now',
        result.refusal.code,
        HttpStatus.CONFLICT,
      );
    }
    return result.view;
  }

  /** The plan of the old project again, with at most this many generated pictures. */
  private retryPlan(source: VideoProjectWithShots, pictures: number): BuiltPlan {
    const plan = source.spec as unknown as StoredVideoPlan;
    return buildPlan({
      look: plan.look,
      best: plan.best,
      board: plan.storyboard,
      wantedHeight: source.height,
      voice: plan.voiceText !== null,
      voiceNotice: plan.voiceNotice,
      music: plan.musicPrompt !== null,
      pictures,
      language: source.language ?? 'en',
      ...(source.title === null ? {} : { title: source.title }),
    });
  }

  /** Clips of the old project that may be used again, except the scene being redone. */
  private reusableRows(
    source: VideoProjectWithShots,
    redoSceneId: string | undefined,
  ): VideoShot[] {
    const settings = this.settings.read();
    const needUntil = addMinutes(this.clock(), settings.jobTimeoutMinutes);
    return source.shots.filter(
      (shot) => shot.sceneId !== redoSceneId && isReusable(source, shot, needUntil),
    );
  }

  private async composeReady(): Promise<boolean> {
    try {
      return (await this.compose.capabilities()).enabled;
    } catch {
      return false;
    }
  }

  /** Pictures are the one optional purchase: a wallet that cannot cover them gets the video without, not a refusal. */
  private async saveAffordable(input: SaveProjectInput, bare: BuiltPlan): Promise<CreateResult> {
    const result = await this.save(input);
    const isShortForPictures =
      !result.ok &&
      result.refusal.code === 'NO_CREDIT' &&
      input.built.plan.units.pictures.length > 0;
    return isShortForPictures ? this.save({ ...input, built: bare }) : result;
  }

  private async save(input: SaveProjectInput): Promise<CreateResult> {
    const settings = this.settings.read();
    const { built } = input;
    const { plan } = built;
    const reusedBy = reusedByKey(input.reuse);
    const units = pricedUnits(plan, reusedBy);
    const priced = await this.price(input.userId, units);
    if (!priced.ok) return priced;
    const { quote, account } = priced;
    plan.units = units;
    plan.vendorLines = Object.fromEntries(
      quote.lines.map((line) => [line.ref, line.chargeMicroUsd]),
    );

    const isFreeVideo = account.isFreePlan && plan.look === 'DRAWN';
    const refusal = await this.payerRefusal({
      isFreeVideo,
      isFreePlan: account.isFreePlan || account.filmedBlocked === true,
      account,
      look: plan.look,
      seconds: built.targetSeconds,
      priceMicro: quote.priceMicroUsd,
      userId: input.userId,
    });
    if (refusal !== null) return refusal;

    const data = newProjectData({
      save: input,
      plan,
      rows: quotedRows(built, reusedBy, quote),
      isFreeVideo,
      priceMicroUsd: quote.priceMicroUsd,
      now: this.clock(),
      settings,
    });
    const project = await this.store.create(data);
    const start = {
      userId: input.userId,
      confirmFirst: input.request?.confirmFirst,
      startBy: input.request?.startBy,
    };
    return this.afterCreate(project, start, settings.confirmAboveCents);
  }

  /** The price of what is bought and what the account is, or the refusal that says why neither can be known. */
  private async price(userId: string, units: VideoUnits): Promise<PricedVideo> {
    let quote: MoneyQuote;
    let account: VideoAccount;
    try {
      quote = await this.money.quote({ userId, units });
      account = await this.money.account(userId);
    } catch {
      return refuse('MONEY_UNAVAILABLE');
    }
    if (quote.ok) return { ok: true, quote, account };
    return quote.code === 'UNPRICED'
      ? refuse('UNPRICED', { ref: quote.ref ?? '' })
      : refuse('MONEY_UNAVAILABLE');
  }

  /** A cheap or free video starts at once; a dear one, or one asked to wait, waits for the user's Start. */
  private async afterCreate(
    project: VideoProjectWithShots,
    { userId, confirmFirst, startBy }: VideoStartRequest,
    confirmAboveCents: number,
  ): Promise<CreateResult> {
    // Nobody is shown a card for a video that lands after the caller gave up, so it costs nothing by itself.
    const late = startBy !== undefined && this.clock().getTime() > startBy;
    const waits =
      confirmFirst === true ||
      late ||
      (project.payer !== 'PLAN_FREE_COUNT' &&
        needsStartPress(project.quotedMicroUsd, confirmAboveCents));
    if (project.status === VideoProjectStatus.DRAFT && !waits) {
      try {
        return {
          ok: true,
          projectId: project.id,
          view: await this.lifecycle.start(userId, project.id),
        };
      } catch {
        // The card shows Start and the real reason when the user presses it.
      }
    }
    return { ok: true, projectId: project.id, view: await this.lifecycle.view(project) };
  }

  /** Who pays, and whether this video may be made at all for that payer. */
  private async payerRefusal(input: PayerRefusalInput): Promise<CreateRefused | null> {
    const settings = this.settings.read();
    if (input.isFreePlan && input.look === 'FILMED') return refuse('FREE_NOT_ALLOWED');
    if (input.isFreeVideo) return this.freeVideoRefusal(input);
    if (input.priceMicro > settings.maxCostCents * MICRO_PER_CENT) {
      return refuse('OVER_MAX_COST', { max: settings.maxCostCents });
    }
    return canPayFor(input.account, input.priceMicro)
      ? null
      : refuse('NO_CREDIT', { priceMicroUsd: input.priceMicro });
  }

  /** The monthly free video: short, cheap for the platform, one place a month, inside the platform's daily cap. */
  private async freeVideoRefusal(input: PayerRefusalInput): Promise<CreateRefused | null> {
    const settings = this.settings.read();
    const now = this.clock();
    if (input.seconds > settings.freeMaxSeconds) {
      return refuse('TOO_LONG', { max: settings.freeMaxSeconds });
    }
    if (input.priceMicro > settings.freeMaxCostCents * MICRO_PER_CENT) {
      return refuse('OVER_MAX_COST');
    }
    const used = await this.store.countFreeSince(input.userId, startOfUtcMonth(now));
    if (used >= settings.freePerMonth) return refuse('FREE_USED');
    // The price shown to nobody is still the platform's upper bound for this video.
    const spent = await this.store.platformSpendMicroSince(startOfUtcDay(now));
    return spent + input.priceMicro > settings.platformDailyCents * MICRO_PER_CENT
      ? refuse('PLATFORM_CAP')
      : null;
  }
}
