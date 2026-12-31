import type { AssembleSpec, MotionSpec } from '@claw/shared-convert';

/**
 * Everything the runner needs from outside this folder, as plain interfaces. The runner never imports a
 * vendor client, an HTTP client or the wallet: it is tested with fakes and wired in the module.
 */

// -----------------------------------------------------------------------------------------------
// Money. Every paid step holds and settles under its own stable key through the pay-as-you-go meter (the seam does
// it for a clip, the audio makers do it for voice and music). The 20% margin lives only in auth-service: the price
// of a quote already has it, and nothing here multiplies anything.

export type VideoPayerKind = 'PLAN_FREE_COUNT' | 'CREDIT' | 'NONE';

export interface UnitShot {
  ref: string;
  provider: string;
  /** The price row, for example `gemini-omni-1.2-flash@720p`. */
  priceKey: string;
  seconds: number;
  references: number;
}

export interface VideoUnits {
  shots: UnitShot[];
  pictures: { ref: string; count: number }[];
  voice: { ref: string; characters: number } | null;
  music: { ref: string; units: number } | null;
}

/** One line asked of auth-service's media quote. */
export interface MediaPriceItem {
  provider: string;
  model: string;
  videoSeconds?: number;
  ttsCharacters?: number;
  imageUnits?: number;
}

export type MoneyRefusalCode = 'UNPRICED' | 'UNAVAILABLE';

export type MoneyQuote =
  | {
      ok: true;
      /** What the user pays for all of it, margin included. */
      priceMicroUsd: number;
      /** What each `ref` would charge, margin included. An upper bound of what a lost step costs the platform. */
      lines: { ref: string; chargeMicroUsd: number }[];
    }
  | { ok: false; code: MoneyRefusalCode; ref?: string };

/** What the account is, as far as a video is concerned. */
export interface VideoAccount {
  /** On the Free plan with no credit: gets the monthly platform-paid drawn video. */
  isFreePlan: boolean;
  /** Has credit to spend, or is an admin: may buy a filmed video. */
  canBuy: boolean;
  /** What the wallet can spend now; absent for an administrator (nothing to run out of). */
  availableMicroUsd?: number;
  /** On the Free plan with bought credit: may pay for a drawn video, never a filmed one. */
  filmedBlocked?: boolean;
}

export interface VideoMoneyPort {
  quote(input: { userId: string; units: VideoUnits }): Promise<MoneyQuote>;
  account(userId: string): Promise<VideoAccount>;
  /**
   * Gives back what the wallet paid for the named holds (a video that was not delivered through our fault). Each hold
   * is refunded once. `pending`: a hold is still open, nothing moved yet, ask again.
   */
  refundHolds(input: {
    userId: string;
    since: Date;
    requestIds: readonly string[];
  }): Promise<{ pending: boolean; refundedMicroUsd: number }>;
}

// ---------------------------------------------------------------------------------------------
// Vendor media (the seam, VIDEO-SEAM.md).

export interface FilmShotRequest {
  userId: string;
  projectId: string;
  shotId: string;
  /** Stable for this shot and rung, so a repeated delivery never buys a second clip. */
  requestId: string;
  provider: string;
  model: string;
  height: number;
  seconds: number;
  shape: '16:9' | '9:16' | '1:1';
  prompt: string;
  referenceFileIds: readonly string[];
  sound: boolean;
  /** Set on a restart: the vendor already has the job, only wait for it. */
  resumeOperationId: string | null;
  /** Epoch ms the try began (the row's vendor-call time); the seam needs it with a resume to know how long the hold ran. */
  heldSince: number | null;
  /** Called when the pay-as-you-go hold for this try exists. */
  onHold(reservationId: string): Promise<void>;
  /** Called the moment the vendor accepts the job, so a restart never starts a second one. */
  onOperation(operationId: string): Promise<void>;
  isCancelled(): Promise<boolean>;
}

export type FilmShotOutcome =
  | {
      kind: 'STORED';
      fileId: string;
      bytes: number;
      ms: number;
      sourceHeight: number;
      /** What this call cost us, when the adapter knows. Null: the quoted vendor price is used. */
      vendorMicroUsd: number | null;
    }
  /** The vendor said no (safety, unsupported). The next vendor tries. Nothing was billed. */
  | { kind: 'REFUSED'; reason: string }
  | { kind: 'FAILED'; reason: string; vendorMayHaveBilled: boolean }
  | { kind: 'CANCELLED'; vendorMayHaveBilled: boolean };

export interface ShotRunnerPort {
  filmShot(request: FilmShotRequest): Promise<FilmShotOutcome>;
  /**
   * The clip is kept: book what its hold covers (the measured seconds). Safe to repeat. After a restart only the
   * reservation id is known, and the hold is then finalized on the asked seconds (the vendor did the work, once).
   */
  /** Gives back the hold of a clip that was stored but not kept (the judge sent it back). Safe to repeat. */
  release(input: { requestId: string; reservationId: string | null }): Promise<void>;
  settle(input: {
    requestId: string;
    reservationId: string | null;
    /** The seconds the clip was asked for: a lost settlement is finalized on them (the vendor did the work). */
    seconds: number;
  }): Promise<void>;
}

/** What a voice or music piece needs to be booked once its row is stored (also after a restart). */
export interface AudioSettleInput {
  requestId: string;
  reservationId: string | null;
  /** The characters spoken (voice) or 1 (a song): a lost settlement is finalized on these, never released. */
  units: number;
}

export interface MadeAudio {
  fileId: string;
  ms: number;
  bytes: number;
  vendorMicroUsd: number | null;
}

export type AudioOutcome =
  { kind: 'MADE'; audio: MadeAudio } | { kind: 'UNAVAILABLE'; reason: string };

export interface VoiceMakerPort {
  /** False when no voice vendor of the admin list can be priced and called: voice is then never offered. */
  available(): boolean;
  /** Every id a hold of this row may have been taken under, for a refund. */
  holdRequestIds(rowRequestId: string): string[];
  /** The row this much speech is priced on. */
  priceItem(characters: number): MediaPriceItem;
  /** Books the stored voice: finalizes its hold on the measured units. Safe to repeat. */
  settle(input: AudioSettleInput): Promise<void>;
  /** Gives the hold of a voice that was never kept back (the vendor never delivered). Safe to repeat. */
  release(requestId: string, reservationId: string | null): Promise<void>;
  speak(request: {
    userId: string;
    projectId: string;
    requestId: string;
    text: string;
    language: string;
    /** Called with the auth-service reservation id right after the hold is taken. */
    onHold(reservationId: string): Promise<void>;
    isCancelled(): Promise<boolean>;
  }): Promise<AudioOutcome>;
}

export interface MusicMakerPort {
  available(): boolean;
  /** Every id a hold of this row may have been taken under, for a refund. */
  holdRequestIds(rowRequestId: string): string[];
  priceItem(units: number): MediaPriceItem;
  settle(input: AudioSettleInput): Promise<void>;
  release(requestId: string, reservationId: string | null): Promise<void>;
  compose(request: {
    userId: string;
    projectId: string;
    requestId: string;
    prompt: string;
    seconds: number;
    /** Called with the auth-service reservation id right after the hold is taken. */
    onHold(reservationId: string): Promise<void>;
    isCancelled(): Promise<boolean>;
  }): Promise<AudioOutcome>;
}

export type PictureOutcome =
  | { kind: 'MADE'; fileId: string; bytes: number }
  /** Refused, failed or stopped: the scene is drawn without a picture. */
  | { kind: 'UNAVAILABLE'; reason: string };

/** A generated picture of one drawn scene, made by our own image generation. */
export interface PictureMakerPort {
  make(request: {
    userId: string;
    /** The shot row id: the hold is `video-picture:<id>`. */
    requestId: string;
    prompt: string;
    shape: '16:9' | '9:16' | '1:1';
    onHold(reservationId: string): Promise<void>;
    isCancelled(): Promise<boolean>;
  }): Promise<PictureOutcome>;
  /** Books the stored picture: finalizes its hold. Safe to repeat. */
  settle(input: { requestId: string; reservationId: string | null }): Promise<void>;
  /** Gives the hold of a picture that was never kept back. Safe to repeat. */
  release(requestId: string, reservationId: string | null): Promise<void>;
}

/** The quality check of a first-try clip. The platform pays the judge. */
export type JudgeOutcome =
  | { kind: 'PASS'; costMicroUsd: number }
  | { kind: 'FAIL'; costMicroUsd: number }
  /** No answer (not configured, timeout, no frame): the clip is delivered without the check. */
  | { kind: 'SKIPPED' };

export interface ShotJudgePort {
  judge(input: {
    userId: string;
    fileId: string;
    brief: string;
    seconds: number;
    passScore: number;
  }): Promise<JudgeOutcome>;
}

// ---------------------------------------------------------------------------------------------
// file-service

export type ComposeRequest =
  { kind: 'motion'; spec: MotionSpec } | { kind: 'assemble'; spec: AssembleSpec };

export type ComposeOutcome =
  { ok: true; fileId: string; bytes: number } | { ok: false; errorCode: string; stopped: boolean };

export interface ComposePort {
  capabilities(): Promise<{ enabled: boolean; maxWaitMs: number }>;
  run(input: {
    userId: string;
    requestId: string;
    locale?: string;
    request: ComposeRequest;
    signal?: AbortSignal;
  }): Promise<ComposeOutcome>;
  stop(userId: string, requestId: string): Promise<void>;
}

export interface FileKeeperPort {
  /** Deletes a kept file of its owner. True when it is gone (also when it was already gone). */
  deleteFile(userId: string, fileId: string): Promise<boolean>;
}

export interface VideoPortsReadiness {
  ready: boolean;
  missing: string[];
}
