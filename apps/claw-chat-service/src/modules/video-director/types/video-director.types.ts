import type { StoryboardKind } from '../enums/storyboard-kind.enum';
import type { DirectorFailure } from '../enums/director-failure.enum';
import type { StoryboardShape } from '../enums/storyboard-shape.enum';
import type { MotionSpec } from './motion-spec.port';

/** Every number here is an admin setting read by the caller; none has a default in this folder. */
export interface DirectorLimits {
  maxShots: number;
  maxScenes: number;
  maxTotalSeconds: number;
  maxCharacters: number;
  maxPlaces: number;
  maxReferencesPerShot: number;
  maxShotPromptChars: number;
  maxTextChars: number;
  maxItems: number;
  maxSayCharsPerSecond: number;
  maxMaterialChars: number;
  maxReplyChars: number;
  maxOutputTokens: number;
}

export interface DirectorAsset {
  id: string;
  kind: 'picture' | 'video' | 'audio';
  name: string;
}

export interface DirectorRequest {
  kind: StoryboardKind;
  request: string;
  material?: string;
  language: string;
  shape: StoryboardShape;
  targetSeconds: number;
  voice: boolean;
  music: boolean;
  captions: boolean;
  assets: readonly DirectorAsset[];
  motion?: { height: 480 | 720 | 1080; fps: 24 | 30; style: string };
}

export interface FilmedCharacter {
  id: string;
  description: string;
}

export interface FilmedPlace {
  id: string;
  description: string;
}

export interface FilmedShot {
  id: string;
  seconds: number;
  prompt: string;
  characterIds: string[];
  placeId?: string;
  assetIds: string[];
  say?: string;
  keepSound: boolean;
}

export interface FilmedStoryboard {
  version: 1;
  kind: 'filmed';
  language: string;
  shape: StoryboardShape;
  characters: FilmedCharacter[];
  places: FilmedPlace[];
  shots: FilmedShot[];
}

export interface PromptPair {
  system: string;
  user: string;
}

export interface DirectorCall extends PromptPair {
  maxOutputTokens: number;
}

/** The one model call this folder needs; the caller wires the real chat model and bills it. */
export type DirectorComplete = (call: DirectorCall) => Promise<string>;

export type DirectorSuccess<Board> = { ok: true; storyboard: Board; repaired: boolean };
export type DirectorError = {
  ok: false;
  reason: DirectorFailure;
  issues: string[];
};
export type DirectorResult<Board> = DirectorSuccess<Board> | DirectorError;

export interface ParseContext {
  limits: DirectorLimits;
  assets: readonly DirectorAsset[];
  shape: StoryboardShape;
  voice: boolean;
  music: boolean;
}

export type ParseOutcome<Board> =
  { ok: true; storyboard: Board } | { ok: false; refused: boolean; issues: string[] };

/** A storyboard of either kind: filmed shots, or drawn scenes. */
export type Storyboard = FilmedStoryboard | MotionSpec;

/** What one try gave: the storyboard to keep, the problems to send back, or both (usable but lacking). */
export interface StoryboardAcceptance {
  storyboard?: Storyboard;
  issues: string[];
}
