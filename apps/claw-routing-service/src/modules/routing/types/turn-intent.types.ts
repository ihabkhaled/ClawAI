import type { FileIntent, TurnIntentKind } from '@claw/shared-types';
import type {
  MEDIA_HEIGHTS,
  MEDIA_LOOKS,
  MEDIA_SHAPES,
  MEDIA_SOURCES,
  MEDIA_STYLES,
} from '../constants/turn-intent.constants';
import type { FileAwareTurnIntentPayload, FileManifest } from './file-understanding.types';

/**
 * What the user said about a video they want made. Every field is optional: a field the user did not say
 * is absent, and the admin defaults fill it downstream.
 */
export interface MediaIntent {
  seconds?: number;
  shape?: (typeof MEDIA_SHAPES)[number];
  height?: (typeof MEDIA_HEIGHTS)[number];
  style?: (typeof MEDIA_STYLES)[number];
  look?: (typeof MEDIA_LOOKS)[number];
  voice?: boolean;
  voiceLanguage?: string;
  music?: boolean;
  source?: (typeof MEDIA_SOURCES)[number];
}

/** The published turn intent with the file contract and the media part (both additive on the wire). */
export type MediaAwareTurnIntentPayload = FileAwareTurnIntentPayload & { media?: MediaIntent };

/**
 * What the previous assistant turn in the thread produced. Sent by
 * chat-service on `message.created` as `previousTurnKind` (ADR-218), so
 * "regenerate" / "again" can re-do the previous turn's kind.
 */
export type PreviousTurnKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

/** What a MANUAL pick can produce: a chat model answers in text, the rest generate. */
export type PickedModelKind = 'CHAT' | 'IMAGE' | 'VIDEO' | 'FILE';

/** The validated answer of the turn-intent classifier. */
export interface TurnIntentAnswer {
  intent: TurnIntentKind;
  fileFormat: string | null;
  confidence: number;
  /** The raw `file` object of the answer; validated on its own so a bad one never loses the kind. */
  file?: unknown;
  /** Set after the deterministic gate, only when the turn carried a file manifest. */
  fileIntent?: FileIntent;
  /** The raw `media` object of the answer; read field by field so a bad field never loses the kind. */
  media?: unknown;
  /** Set after the media gate, only for a VIDEO turn that stated something. */
  mediaIntent?: MediaIntent;
}

/** What the classifier is told about one turn. */
export interface TurnIntentRequest {
  message: string;
  /** Whose PAYG wallet pays for the classifier call. Absent = unmetered. */
  userId?: string;
  threadId?: string;
  previousTurnKind?: PreviousTurnKind;
  attachmentMimeTypes?: readonly string[];
  /** MANUAL only: what the picked model can produce. */
  pickedModelKind?: PickedModelKind;
  /** Present when the publisher speaks file understanding v2. */
  fileManifest?: FileManifest;
}

export interface TurnIntentCacheEntry {
  answer: TurnIntentAnswer;
  expiresAt: number;
}

/**
 * One request's turn intent, written while routing and read by
 * `RoutingManager.evaluateRoute` to put `turnIntent` on the decision.
 * `classified` makes the classifier run at most once per request even when
 * two routing steps ask (AUTO gate, then the heuristic path).
 */
export interface TurnIntentSlot {
  classified?: boolean;
  answer?: TurnIntentAnswer | null;
  payload?: FileAwareTurnIntentPayload;
}
