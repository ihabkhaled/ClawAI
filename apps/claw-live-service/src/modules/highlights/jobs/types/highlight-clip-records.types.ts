import type {
  HighlightCandidate,
  HighlightClip,
  HighlightClipEdit,
  HighlightJob,
  HighlightJobModel,
  HighlightRendition,
  HighlightRenditionAspect,
  HighlightVote,
} from '../../../../generated/prisma';

/** A clip with what its view needs: live renditions, the newest re-cut, the votes and the job. */
export type HighlightClipRow = HighlightClip & {
  renditions: HighlightRendition[];
  edits: HighlightClipEdit[];
  candidate: Pick<HighlightCandidate, 'finalScore'> & { votes: HighlightVote[] };
  job: Pick<
    HighlightJob,
    'clipsExpireAt' | 'resultsWipedAt' | 'status' | 'durationMs' | 'sourceExpiresAt'
  > & { models: HighlightJobModel[] };
};

export type HighlightClipTextChange = {
  title?: string;
  description?: string;
  tags?: string;
};

export type HighlightClipTextUpdate = {
  userId: string;
  clipId: string;
  copyVersion: number;
  change: HighlightClipTextChange;
};

/** A file of a deleted clip that still has to leave the volume. */
export type HighlightRemovableAsset = {
  id: string;
  relativePath: string;
};

/** A re-cut as the API queues it. */
export type HighlightNewClipEdit = {
  jobId: string;
  clipId: string;
  userId: string;
  startMs: number;
  endMs: number;
  aspect: HighlightRenditionAspect;
  framing: string;
  captions: boolean;
};
