import { type TranscribeMediaOutcome, type TranscribeMediaRefusal } from '../../../common/enums';

/** One timed piece of the transcript, in whole seconds from the start. */
export interface TranscribeMediaSegment {
  startSec: number;
  text: string;
}

/** `POST /internal/files/transcribe-media` 200 body. */
export interface TranscribeMediaResult {
  outcome: TranscribeMediaOutcome;
  reason: TranscribeMediaRefusal | null;
  segments: TranscribeMediaSegment[];
  language: string | null;
  provider: string | null;
  model: string | null;
  /** Measured (ffprobe) length; 0 when it was never measured. */
  durationSeconds: number;
  /** Everything the platform was billed for this request, in micro-USD. */
  costMicroUsd: number;
  /** False when a rate card could not be read for one of the calls. */
  costKnown: boolean;
}

/** A result before its outcome is named. */
export type UnansweredRecording = Omit<TranscribeMediaResult, 'outcome' | 'reason'>;

/** What the provider walk gave: the transcript part of a result. */
export interface TranscribedPart {
  outcome: TranscribeMediaOutcome;
  reason: TranscribeMediaRefusal | null;
  segments: TranscribeMediaSegment[];
  language: string | null;
}

/** The audio a provider will be sent, and its measured length. */
export interface ReadableRecording {
  base64: string;
  mimeType: string;
  sizeBytes: number;
  seconds: number;
}

/** Either the audio to send, or why nothing will be sent. */
export type RecordingPreparation =
  { ready: true; audio: ReadableRecording } | { ready: false; result: TranscribeMediaResult };
