import type { MotionSpec } from '@claw/shared-convert';

import type { VideoShot } from '../../../generated/prisma';
import type { MoneyQuote, VideoAccount, VideoUnits } from './video-ports.types';
import type { NewShotRow, VideoProjectWithShots } from './video-project-store.types';
import type { VideoProjectView } from './video-project-view.types';

export type VideoShape = '16:9' | '9:16' | '1:1';
export type VideoLook = 'FILMED' | 'DRAWN';

export interface FilmedShotPlan {
  id: string;
  seconds: number;
  prompt: string;
  characterIds: string[];
  placeId?: string;
  assetIds: string[];
  say?: string;
  keepSound: boolean;
}

/** The filmed storyboard exactly as chat-service `video-director` writes it. */
export interface FilmedBoard {
  version: 1;
  kind: 'filmed';
  language: string;
  shape: VideoShape;
  characters: { id: string; description: string }[];
  places: { id: string; description: string }[];
  shots: FilmedShotPlan[];
}

/** Why a video that was asked with a voice has none; the card says it (`videoProject.notices.*`). */
export type VideoVoiceNotice = 'voiceNotInFreeVideo' | 'voiceNotMade';

/** What a project keeps in its `spec` column: the checked storyboard and what was quoted for it. */
export interface StoredVideoPlan {
  version: 1;
  look: VideoLook;
  best: boolean;
  storyboard: FilmedBoard | MotionSpec;
  units: VideoUnits;
  /** What each unit costs us by `ref`: the platform's cost book. Never shown to a user. */
  vendorLines: Record<string, number>;
  voiceText: string | null;
  /** Absent on older projects and when the video has the voice that was asked for. */
  voiceNotice?: VideoVoiceNotice;
  musicPrompt: string | null;
}

/** What chat-service sends to create a project (VIDEO-API.md section 2.1). */
export interface CreateVideoRequest {
  userId: string;
  /** The user's own words, read by the content check together with the storyboard. */
  requestText?: string;
  idempotencyKey: string;
  threadId?: string;
  userMessageId?: string;
  look: VideoLook;
  bestQuality: boolean;
  title?: string;
  language: string;
  shape: VideoShape;
  height?: 360 | 480 | 720 | 1080;
  seconds: number;
  voice: boolean;
  music: boolean;
  captions: boolean;
  storyboard: unknown;
  assetIds?: string[];
  confirmFirst?: boolean;
  startBy?: number;
}

/** What starting a new project reads of its request. */
export type VideoStartRequest = Pick<CreateVideoRequest, 'userId' | 'confirmFirst' | 'startBy'>;

/** What deciding who may make a video reads of a request: no story yet. */
/** The paid audio of a video, priced on its own. */
export type VideoAudioUnits = Pick<VideoUnits, 'voice' | 'music'>;

export type VideoAdmitRequest = Pick<
  CreateVideoRequest,
  'userId' | 'look' | 'shape' | 'seconds' | 'voice'
>;

/**
 * What is asked before a storyboard is written: `seconds` is the length asked for, `longestSeconds` the longest the
 * written story may turn out.
 */
export type VideoPreflightRequest = Pick<
  CreateVideoRequest,
  'userId' | 'look' | 'shape' | 'height' | 'seconds' | 'voice' | 'music'
> & { longestSeconds: number };

/** A refusal known before any story, or whether the account surely covers the finished video. */
export interface VideoPreflightAnswer {
  refusal?: CreateRefusal;
  ownWriter?: boolean;
}

export type CreateRefusalCode =
  | 'OFF'
  | 'NOT_AVAILABLE'
  | 'INVALID_STORYBOARD'
  | 'TOO_LONG'
  | 'SHAPE_OFF'
  | 'LOOK_OFF'
  | 'UNPRICED'
  | 'NO_CREDIT'
  | 'NOT_ON_PLAN'
  | 'FREE_USED'
  | 'OVER_MAX_COST'
  | 'FREE_NOT_ALLOWED'
  | 'PLATFORM_CAP'
  | 'MONEY_UNAVAILABLE';

export interface CreateRefusal {
  code: CreateRefusalCode;
  textKey: string;
  params: Record<string, string | number>;
}

/** A new project's rows and the units its price is asked for. */
export interface BuiltPlan {
  plan: StoredVideoPlan;
  rows: NewShotRow[];
  targetSeconds: number;
  narration: string | null;
}

/** What `buildPlan` needs to lay out the rows of a new project. */
export interface BuildPlanInput {
  look: VideoLook;
  best: boolean;
  board: FilmedBoard | MotionSpec;
  wantedHeight: number;
  voice: boolean;
  /** A voice was asked and the plan allows one, whether or not there are lines to speak. */
  voiceAsked?: boolean;
  /** A reason already known: the plan leaves the voice out, or the video is made again. */
  voiceNotice?: VideoVoiceNotice | undefined;
  music: boolean;
  /** How many drawn text scenes get a generated picture at most; absent or 0 means none. */
  pictures?: number;
  language: string;
  title?: string;
}

export type CreateAccepted = { ok: true; projectId: string; view: VideoProjectView };
export type CreateRefused = { ok: false; refusal: CreateRefusal };
export type CreateResult = CreateAccepted | CreateRefused;

/** The answer of the meter for a project: the price and what the account is, or the reason it cannot be priced. */
export type PricedVideo =
  { ok: true; quote: Extract<MoneyQuote, { ok: true }>; account: VideoAccount } | CreateRefused;

/** What the create service saves a project from: a fresh request, or an old project made again. */
export interface SaveProjectInput {
  userId: string;
  request: CreateVideoRequest | undefined;
  height: number;
  built: BuiltPlan;
  captions: boolean;
  reuse: readonly VideoShot[];
  from?: VideoProjectWithShots;
}

/** What decides who pays for a video and whether it may be made at all. */
export interface PayerRefusalInput {
  isFreeVideo: boolean;
  isFreePlan: boolean;
  account: { canBuy: boolean; availableMicroUsd?: number };
  look: VideoLook;
  seconds: number;
  priceMicro: number;
  userId: string;
}

/** What a create request gets besides its pictures and shots, decided before the plan is built. */
export type VideoExtras = Pick<BuildPlanInput, 'voice' | 'voiceAsked' | 'voiceNotice' | 'music'>;
