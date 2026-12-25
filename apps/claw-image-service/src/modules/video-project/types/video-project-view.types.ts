import type { VideoVoiceNotice } from './video-project-plan.types';

/**
 * The card's own words (apps/claw-frontend/src/types/video-project.types.ts and src/enums/video-project.enum.ts).
 * The values are the card's enum VALUES, so the hook needs no map. Keep them in step with that file.
 */
export type CardStatus =
  'awaitingStart' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type CardStepKey =
  'storyboard' | 'pictures' | 'voice' | 'music' | 'shots' | 'assemble' | 'check';
export type CardStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';
export type CardKind = 'filmed' | 'drawn';
export type CardErrorCode =
  | 'refused'
  | 'vendorFailed'
  | 'noCredit'
  | 'timedOut'
  | 'assembleFailed'
  | 'unsafe'
  | 'planLimit'
  | 'unknown';

export interface VideoProjectView {
  id: string;
  title?: string;
  kind: CardKind;
  status: CardStatus;
  steps: { key: CardStepKey; status: CardStepStatus; percent?: number }[];
  shots: {
    id: string;
    status: CardStepStatus;
    sourceHeight?: number;
    drawnInstead?: boolean;
    canRetry: boolean;
  }[];
  queuePosition: number | null;
  price: { micros: number; isEstimate: boolean } | null;
  errorCode: CardErrorCode | null;
  /** Why the video has no voice although one was asked for. */
  notice?: VideoVoiceNotice;
  final: { height: number; seconds: number } | null;
  captionsLanguage?: string;
  /** Extra, ignored by the card. */
  videoFileId: string | null;
  hasCaptions: boolean;
  progressPercent: number;
}
