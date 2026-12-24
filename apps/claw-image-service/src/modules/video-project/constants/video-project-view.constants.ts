import { VideoProjectStatus } from '../../../generated/prisma';
import type { CardErrorCode, CardStatus } from '../types/video-project-view.types';
import { VIDEO_END_CODES } from './video-project-runtime.constants';

/** The card's word for each project state. */
export const CARD_STATUS_OF: Readonly<Record<VideoProjectStatus, CardStatus>> = {
  [VideoProjectStatus.DRAFT]: 'awaitingStart',
  [VideoProjectStatus.QUEUED]: 'queued',
  [VideoProjectStatus.RUNNING]: 'running',
  [VideoProjectStatus.COMPLETED]: 'completed',
  [VideoProjectStatus.FAILED]: 'failed',
  [VideoProjectStatus.STOPPED]: 'cancelled',
};

/** The card's word for each end code the card shows a reason for. */
export const CARD_ERROR_OF: Readonly<Record<string, CardErrorCode>> = {
  NO_CREDIT: 'noCredit',
  [VIDEO_END_CODES.VENDOR_REFUSED]: 'refused',
  [VIDEO_END_CODES.VENDOR_FAILED]: 'vendorFailed',
  [VIDEO_END_CODES.TIMED_OUT]: 'timedOut',
  [VIDEO_END_CODES.ASSEMBLE_FAILED]: 'assembleFailed',
  [VIDEO_END_CODES.SCENE_UNAVAILABLE]: 'vendorFailed',
  [VIDEO_END_CODES.COMPOSE_OFF]: 'assembleFailed',
  [VIDEO_END_CODES.UNSAFE]: 'unsafe',
  [VIDEO_END_CODES.PLAN_LIMIT]: 'planLimit',
};
