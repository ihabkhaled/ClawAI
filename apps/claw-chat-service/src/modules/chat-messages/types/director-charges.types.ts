import type { VideoStoryRefundState } from '../../../generated/prisma';

/** What the storyboard of one video attempt cost the user, held until the story has come to something. */
export interface DirectorCharges {
  /** The ids of the paid director calls; the same ids name their credit holds. */
  requestIds: string[];
  /** The plan-token counting of those calls, not yet run. */
  counts: Array<() => Promise<void>>;
  /** Puts the ids on record before their paid call, so a process that dies cannot lose them. */
  onRequest?: (requestIds: string[]) => Promise<void>;
  /** True once the story became a project, or was rejected because of what was asked. */
  keep: boolean;
}

/** One refund owed, as it is kept until auth-service books it. */
/** `known` = already on record (a turn delivered again); `over` = the user's hourly limit is used up. */
export type VideoStoryRefundClaim = 'claimed' | 'known' | 'over';

export interface VideoStoryRefundRecord {
  /** The first request id, so a turn answered twice owes once. */
  id: string;
  userId: string;
  requestIds: string[];
  state: VideoStoryRefundState;
  attempts: number;
  createdAt: Date;
}
