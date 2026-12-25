import type { MotionSpec } from '@claw/shared-convert';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import {
  VideoProjectKind,
  VideoProjectStatus,
  VideoShotKind,
  VideoShotStatus,
} from '../../../generated/prisma';
import { ImagePlanGateManager } from '../../image-generation/managers/image-plan-gate.manager';
import {
  ASSEMBLE_MAX_CAPTIONS,
  VIDEO_CLOCK,
  VIDEO_MONEY_PORT,
  VIDEO_PROJECT_ERRORS,
  VIDEO_PROJECT_STORE,
  VIDEO_SETTINGS,
} from '../constants/video-project-runtime.constants';
import { VideoProjectWorkerManager } from '../managers/video-project-worker.manager';
import type { FilmedBoard, StoredVideoPlan } from '../types/video-project-plan.types';
import type { VideoSettingsReader } from '../types/video-project-settings.types';
import type { VideoProjectStore, VideoProjectWithShots } from '../types/video-project-store.types';
import type { VideoProjectView } from '../types/video-project-view.types';
import type { VideoAccount, VideoMoneyPort } from '../types/video-ports.types';
import { buildCaptions, toWebVtt } from '../utilities/video-project-captions.utility';
import { narrationLines } from '../utilities/video-project-plan.utility';
import { canPayFor } from '../utilities/video-project-money.utility';
import { startOfUtcMonth } from '../utilities/video-project-day.utility';
import { isTerminalProject } from '../utilities/video-project-transitions.utility';
import { toProjectView } from '../utilities/video-project-view.utility';

/** Start, stop, read, list and captions of a project. Every read and write names the owner; a stranger gets the same 404. */
@Injectable()
export class VideoProjectLifecycleService {
  constructor(
    @Inject(VIDEO_PROJECT_STORE) private readonly store: VideoProjectStore,
    @Inject(VIDEO_SETTINGS) private readonly settings: VideoSettingsReader,
    @Inject(VIDEO_MONEY_PORT) private readonly money: VideoMoneyPort,
    @Inject(VIDEO_CLOCK) private readonly clock: () => Date,
    private readonly worker: VideoProjectWorkerManager,
    private readonly planGate: ImagePlanGateManager,
  ) {}

  /**
   * The switch stops new videos, starts and retries only, answering like a missing route. What a user already made
   * stays readable, listed and stoppable, and a video already running finishes and settles.
   */
  assertOn(): void {
    if (!this.settings.read().projectsEnabled) {
      throw new BusinessException(
        'Video projects are not available',
        VIDEO_PROJECT_ERRORS.OFF,
        HttpStatus.NOT_FOUND,
      );
    }
  }

  async require(userId: string, id: string): Promise<VideoProjectWithShots> {
    const project = await this.store.findByIdForUser(id, userId);
    if (project === null) {
      throw new BusinessException(
        'Video project not found',
        VIDEO_PROJECT_ERRORS.NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    return project;
  }

  async view(project: VideoProjectWithShots): Promise<VideoProjectView> {
    const position =
      project.status === VideoProjectStatus.QUEUED && project.confirmedAt !== null
        ? await this.store.queuePositionOf(project.id, project.confirmedAt)
        : null;
    return toProjectView(project, position);
  }

  async get(userId: string, id: string): Promise<VideoProjectView> {
    return this.view(await this.require(userId, id));
  }

  async list(
    userId: string,
    limit: number | undefined,
    cursor: string | undefined,
  ): Promise<{ items: VideoProjectView[]; nextCursor: string | null }> {
    const size = Math.min(Math.max(limit ?? 0, 1), this.settings.read().listPageSize);
    const rows = await this.store.listForUser(userId, size + 1, cursor);
    const page = rows.slice(0, size);
    const items: VideoProjectView[] = [];
    for (const row of page) {
      const full = await this.store.findByIdForUser(row.id, userId);
      if (full !== null) items.push(await this.view(full));
    }
    return { items, nextCursor: rows.length > size ? (page.at(-1)?.id ?? null) : null };
  }

  /**
   * Draft to queued. Safe to repeat and to race: one write turns the draft into work, every other caller sees the
   * project already started. Nothing is charged here; each paid step holds its own money when it begins.
   */
  async start(userId: string, id: string): Promise<VideoProjectView> {
    const project = await this.require(userId, id);
    if (project.status !== VideoProjectStatus.DRAFT) return this.view(project);
    this.assertOn();
    const settings = this.settings.read();
    const now = this.clock();
    if (project.quoteExpiresAt === null || project.quoteExpiresAt <= now) {
      throw new BusinessException(
        'The price has expired. Ask again for a fresh one.',
        VIDEO_PROJECT_ERRORS.QUOTE_EXPIRED,
        HttpStatus.CONFLICT,
      );
    }
    await this.assertRoom(userId, settings.perUserAtOnce, settings.queueLimit);
    await this.assertPayerAllows(userId, project);
    if (project.payer === 'PLAN_FREE_COUNT')
      await this.assertFreePlace(userId, settings.freePerMonth, now);
    // The checks above answer early; this one decides, when several Starts arrive together.
    const outcome = await this.store.confirmStart(id, userId, now, {
      perUserAtOnce: settings.perUserAtOnce,
      freePerMonth: settings.freePerMonth,
      freeSince: startOfUtcMonth(now),
    });
    if (outcome === 'busy') throw this.alreadyRunning();
    if (outcome === 'freeUsed') throw this.freeVideoUsed();
    const fresh = await this.require(userId, id);
    this.worker.kick(id);
    return this.view(fresh);
  }

  /**
   * Every payer check of creation again, on Start: the plan, the credit and what may be filmed can all have changed
   * since the quote. The free drawn video is the plan's own allowance; a filmed video is never the free one.
   */
  private async assertPayerAllows(userId: string, project: VideoProjectWithShots): Promise<void> {
    await this.planGate.assertTrialLive(userId);
    const isFilmed = project.kind === VideoProjectKind.FILMED;
    if (project.payer === 'PLAN_FREE_COUNT') {
      if (isFilmed) throw this.filmedNotOnPlan();
      return;
    }
    const account = await this.accountOf(userId);
    if (isFilmed && (account.isFreePlan || account.filmedBlocked === true))
      throw this.filmedNotOnPlan();
    if (!account.isFreePlan) await this.planGate.assertCanGenerate(userId);
    if (canPayFor(account, Number(project.quotedMicroUsd))) return;
    throw new BusinessException(
      'Add credit to make this video',
      VIDEO_PROJECT_ERRORS.NO_CREDIT,
      HttpStatus.PAYMENT_REQUIRED,
    );
  }

  private filmedNotOnPlan(): BusinessException {
    return new BusinessException(
      'A filmed video is not part of the free plan',
      VIDEO_PROJECT_ERRORS.NOT_ON_PLAN,
      HttpStatus.FORBIDDEN,
    );
  }

  private async accountOf(userId: string): Promise<VideoAccount> {
    try {
      return await this.money.account(userId);
    } catch {
      throw new BusinessException(
        'Prices are not available right now. Nothing was charged.',
        VIDEO_PROJECT_ERRORS.MONEY_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async assertRoom(userId: string, perUser: number, queueLimit: number): Promise<void> {
    if ((await this.store.countActiveForUser(userId)) >= perUser) {
      throw this.alreadyRunning();
    }
    if ((await this.store.countQueued()) >= queueLimit) {
      throw new BusinessException(
        'The video queue is full. Try again in a moment.',
        VIDEO_PROJECT_ERRORS.QUEUE_FULL,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /** The monthly free video is one place a month; a second draft cannot take a place already used. */
  private async assertFreePlace(userId: string, perMonth: number, now: Date): Promise<void> {
    const used = await this.store.countFreeSince(userId, startOfUtcMonth(now));
    if (used < perMonth) return;
    throw this.freeVideoUsed();
  }

  private alreadyRunning(): BusinessException {
    return new BusinessException(
      'A video of yours is already being made',
      VIDEO_PROJECT_ERRORS.ALREADY_RUNNING,
      HttpStatus.CONFLICT,
    );
  }

  private freeVideoUsed(): BusinessException {
    return new BusinessException(
      "This month's free video is already used",
      VIDEO_PROJECT_ERRORS.NOT_ON_PLAN,
      HttpStatus.FORBIDDEN,
    );
  }

  /** A draft ends at once. A queued or running project is told to stop; its worker finishes what the vendor accepted and ends it. */
  async stop(userId: string, id: string): Promise<VideoProjectView> {
    const project = await this.require(userId, id);
    if (!isTerminalProject(project.status)) {
      await this.store.requestStop(id, userId, this.clock());
    }
    return this.view(await this.require(userId, id));
  }

  /** The captions of a finished video from our own script, or null when it has none. */
  async captions(userId: string, id: string): Promise<string | null> {
    const project = await this.require(userId, id);
    const plan = project.spec as unknown as StoredVideoPlan;
    const voice = project.shots.find(
      (shot) =>
        shot.kind === VideoShotKind.VOICE &&
        shot.status === VideoShotStatus.SETTLED &&
        shot.outputMs !== null,
    );
    if (!project.captions || voice?.outputMs === undefined || voice.outputMs === null) return null;
    const cues = buildCaptions(
      narrationLines(plan.storyboard as FilmedBoard | MotionSpec),
      voice.outputMs,
      this.settings.read().captionChars,
      ASSEMBLE_MAX_CAPTIONS,
    );
    return cues.length === 0 ? null : toWebVtt(cues);
  }

  /** The captions of a finished video, or the same 404 a missing video gives when it has none. */
  async requireCaptions(userId: string, id: string): Promise<string> {
    const vtt = await this.captions(userId, id);
    if (vtt === null) {
      throw new BusinessException(
        'This video has no captions',
        VIDEO_PROJECT_ERRORS.NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    return vtt;
  }

  async linkAssistantMessage(
    userId: string,
    id: string,
    assistantMessageId: string,
  ): Promise<{ linked: 0 | 1 }> {
    return {
      linked: (await this.store.linkAssistantMessage(id, userId, assistantMessageId)) ? 1 : 0,
    };
  }
}
