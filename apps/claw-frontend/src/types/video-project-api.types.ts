import type { VideoProjectView } from '@/types/video-project.types';

/**
 * What the video project routes answer (VIDEO-API.md section 1.1), read defensively: every field is optional
 * and a word may come in any letter case. `toVideoProjectRead` is the only reader; a wire change is a change
 * there and in `VIDEO_PROJECT_API_PATHS`, never in a component. `refund` is not in the contract yet: the
 * card shows a refund line only when the server sends one.
 */
export type VideoProjectStepWire = {
  key?: string;
  status?: string;
  percent?: number | null;
};

export type VideoProjectShotWire = {
  id?: string;
  status?: string;
  sourceHeight?: number | null;
  drawnInstead?: boolean;
  canRetry?: boolean;
};

export type VideoProjectPriceWire = {
  /** Integer micro-dollars: what the user pays. Never a vendor price. */
  micros?: number | null;
  isEstimate?: boolean;
};

export type VideoProjectRefundWire = {
  micros?: number | null;
  placeGivenBack?: boolean;
};

export type VideoProjectFinalWire = {
  height?: number | null;
  seconds?: number | null;
};

export type VideoProjectWire = {
  id: string;
  title?: string | null;
  kind?: string;
  status?: string;
  steps?: VideoProjectStepWire[];
  shots?: VideoProjectShotWire[];
  queuePosition?: number | null;
  price?: VideoProjectPriceWire | null;
  errorCode?: string | null;
  notice?: string | null;
  refund?: VideoProjectRefundWire | null;
  final?: VideoProjectFinalWire | null;
  captionsLanguage?: string | null;
  /** The finished video in file-service. */
  videoFileId?: string | null;
  hasCaptions?: boolean;
};

/** A project read: the card's view plus the places its files are served from. */
export type VideoProjectRead = {
  view: VideoProjectView;
  videoPath: string | undefined;
  captionsPath: string | undefined;
};
