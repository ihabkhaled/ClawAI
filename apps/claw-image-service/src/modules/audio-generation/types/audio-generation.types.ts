import {
  type PaygFinalizeCalls,
  type PaygFinalizeUsage,
  type PaygHold,
} from '@claw/shared-entitlements';

import type { AudioGenerationStatus, AudioKind } from '../../../generated/prisma';

export type AudioGenerationAssetRecord = {
  id: string;
  generationId: string;
  storageKey: string;
  url: string;
  downloadUrl: string;
  mimeType: string;
  sizeBytes: number | null;
  durationSeconds: number | null;
};

export type AudioGenerationRecord = {
  id: string;
  userId: string;
  workspaceId: string | null;
  threadId: string | null;
  messageId: string | null;
  assistantMessageId: string | null;
  kind: AudioKind;
  prompt: string;
  provider: string;
  model: string;
  voice: string | null;
  /** The vendor, model and voice that really answered; null until a vendor has. */
  answeredProvider: string | null;
  answeredModel: string | null;
  answeredVoice: string | null;
  language: string | null;
  speed: number | null;
  style: string | null;
  instrumental: boolean;
  format: string;
  status: AudioGenerationStatus;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  latencyMs: number | null;
  supersededById: string | null;
  paygReservationId: string | null;
  createdAt: Date;
  updatedAt: Date;
  assets: AudioGenerationAssetRecord[];
};

/** The internal contract chat-service codes against. */
export type AudioInternalView = {
  id: string;
  status: AudioGenerationStatus;
  assetUrl?: string;
  mimeType?: string;
  durationSec?: number;
  errorCode?: string;
  errorMessage?: string;
  provider: string;
  model: string;
  /** The voice that spoke (speech only), once a vendor has answered. */
  voice?: string;
  kind: AudioKind;
};

/** What the user-facing routes return: the contract plus ids and the asset detail. */
export type AudioGenerationView = AudioInternalView & {
  threadId: string | null;
  messageId: string | null;
  supersededById: string | null;
  createdAt: Date;
  completedAt: Date | null;
  asset: {
    id: string;
    url: string;
    downloadUrl: string;
    mimeType: string;
    sizeBytes: number | null;
  } | null;
};

export type AudioGenerationWithLatest = AudioGenerationView & { latest: AudioGenerationView };

export type CreateAudioGenerationData = {
  userId: string;
  workspaceId?: string | null;
  threadId?: string | null;
  messageId?: string | null;
  kind: AudioKind;
  prompt: string;
  provider: string;
  model: string;
  voice?: string | null;
  language?: string | null;
  speed?: number | null;
  style?: string | null;
  instrumental?: boolean;
  format: string;
};

/** Who really answered: set on the row when a vendor delivers. */
export type AudioAnswer = {
  provider: string;
  model: string;
  /** The voice the vendor spoke with, or null when the vendor chose its own default. */
  voice: string | null;
};

export type StoreAudioResponse = { fileId: string };

export type AudioProviderConfig = { baseUrl: string; apiKey: string };

export type AudioSynthesisRequest = {
  model: string;
  prompt: string;
  voice: string;
  format: string;
  /** Gemini TTS only: the ceiling the hold allows. Always sent when present. */
  maxOutputTokens?: number;
  /** Speech: a BCP-47 code such as `ar-EG`. Empty or absent: the vendor detects the language. */
  language?: string;
  /** Speech: 1 is normal. Each vendor clamps it to the range it documents. */
  speed?: number;
  /** Speech: delivery direction. Music: style words. */
  style?: string;
  /** Music: no vocals. */
  instrumental?: boolean;
  /** Speech: the longest text one vendor call carries (setting `media.speech.chunkLetters`). */
  chunkCharacters?: number;
  /** The longest this vendor call may take (setting `media.speech|music.timeoutSeconds`). */
  timeoutMs?: number;
};

/** Token usage a provider reported (Gemini `usageMetadata`). */
export type AudioProviderUsage = { promptTokens: number; completionTokens: number };

/** A playable WAV and its length. */
export type AudioClip = { bytes: Buffer; durationSeconds: number };

export type AudioProviderResult = {
  bytes: Buffer;
  mimeType: string;
  durationSeconds: number | null;
  usage: AudioProviderUsage | null;
};

/** One provider call: text in, finished audio out. Providers answer synchronously. */
export type AudioProviderClient = {
  synthesize: (
    config: AudioProviderConfig,
    request: AudioSynthesisRequest,
  ) => Promise<AudioProviderResult>;
};

export type AudioSettlement = {
  hold: PaygHold;
  usage: PaygFinalizeUsage;
  calls: PaygFinalizeCalls;
};

export type ExecuteAudioInput = {
  generationId: string;
  requestId: string;
  userId: string;
  kind: AudioKind;
  provider: string;
  model: string;
  prompt: string;
  voice: string;
  format: string;
  language?: string | null;
  speed?: number | null;
  style?: string | null;
  instrumental?: boolean;
  isCancelled: () => Promise<boolean>;
  /** Called with the auth-service reservation id right after the hold is taken. */
  onHoldReserved: (reservationId: string) => Promise<void>;
};

export type ExecuteAudioResult = {
  fileId: string;
  sizeBytes: number;
  mimeType: string;
  durationSeconds: number | null;
  latencyMs: number;
  settlement: AudioSettlement;
  /** The vendor, model and voice that really answered. */
  answered: AudioAnswer;
};

export type AudioStaleJobRecord = { id: string; paygReservationId: string | null };

export interface ConnectorConfigResponse {
  provider: string;
  apiKey: string;
  baseUrl?: string | null;
}

export interface GeminiSpeechResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

/** Gemini API Interactions response for Lyria: `steps[].content[]` with `audio` blocks. */
export interface LyriaInteractionResponse {
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; data?: string; mime_type?: string; text?: string }>;
  }>;
}

/** How a model is metered: per character sent, per song, or per token. */
export type AudioMeterMode = 'CHARACTERS' | 'SONG' | 'TOKENS';

/** The per-request choices a row stores so a retry repeats them. */
export type AudioOptionFields = Pick<
  CreateAudioGenerationData,
  'instrumental' | 'language' | 'speed' | 'style'
>;
