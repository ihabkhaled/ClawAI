import type { TurnIntentPayload } from '@claw/shared-types';

import type { ImageMaskRefusalCode } from '../../../common/enums';
import type { StoryboardKind } from '../../video-director';
import type { VideoProjectLookKind } from '../enums/video-project-look.enum';
import type { AssembledContext } from './context.types';
import type { LlmResponse } from './execution.types';
import type { ConfirmationLocale } from './save-to-context.types';

/** What the manager needs from one chat turn. */
export interface VideoProjectDispatchInput {
  provider: string;
  model: string;
  context: AssembledContext;
  startTime: number;
  usedFallback: boolean;
  userId: string;
  /** The user's own chat model as a storyboard writer; absent when the thread has none, then the planner chain writes. */
  directorModel?: DirectorModelAsk;
}

/** What image-service's `POST internal/video-projects/preflight` answers; empty when it cannot say. */
export interface VideoProjectPreflight {
  refusal?: VideoProjectRefusal;
  /** The account surely covers the finished video, so the user's own model may write its story. */
  ownWriter?: boolean;
}

/** What image-service's `GET internal/video-projects/director-limits` answers. */
export interface VideoProjectLimitsAnswer {
  enabled: boolean;
  limits: {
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
  };
  defaults: { seconds: number; maxSeconds: number; height: number };
  look: { filmedEnabled: boolean; drawnEnabled: boolean };
  /** Absent from an older image-service. */
  voiceIncluded?: boolean;
}

/** A refusal image-service answers with, in words the chat says itself. */
export interface VideoProjectRefusal {
  code: string;
  textKey: string;
  params: Record<string, string | number>;
}

/** image-service's answer to `POST internal/video-projects`. */
export interface VideoProjectCreateAnswer {
  projectId?: string;
  view?: { status?: string };
  refusal?: VideoProjectRefusal;
}

/** The result of one create try: a project, or the refusal to say. */
export type VideoProjectCreateOutcome =
  | { ok: true; projectId: string }
  | { ok: false; refusal: VideoProjectRefusal }
  /** The shared content gate refused (CONTENT_NOT_ALLOWED) or could not answer (CONTENT_CHECK_UNAVAILABLE). */
  | { ok: false; contentRefusal: ImageMaskRefusalCode }
  | { ok: false; unavailable: true }
  /** The create got no answer and no project was found: it may still be made. */
  | { ok: false; unconfirmed: true };

/** The look a project takes, with the storyboard kind the director writes for it. */
export interface VideoProjectLook {
  look: VideoProjectLookKind;
  kind: StoryboardKind;
}

/** Everything one dispatch decided before it wrote any story. */
export interface VideoProjectTurn {
  input: VideoProjectDispatchInput;
  intent: TurnIntentPayload;
  userText: string;
  seconds: number;
  /** The length the user named; absent when they named none and the admin default applies. */
  askedSeconds?: number;
  language: string;
  locale: ConfirmationLocale;
  limits: VideoProjectLimitsAnswer;
}

/** One write-and-create try: run again as a drawn video, or the final answer (none = single clip path). */
export type VideoProjectAttempt =
  { retryDrawn: true } | { retryDrawn: false; response: LlmResponse | undefined };

/** The chat model that writes the storyboard. */
export interface DirectorModelTarget {
  provider: string;
  model: string;
}

/** One storyboard call on the user's chat model; null means it did not answer and the planner chain takes over. */
export type DirectorModelAsk = (call: {
  system: string;
  user: string;
  maxOutputTokens: number;
}) => Promise<string | null>;
