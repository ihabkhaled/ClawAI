import { HighlightEventType } from '@claw/shared-types';
import type {
  HighlightJobDetail,
  HighlightStageProgressData,
  HighlightStageView,
  HighlightStreamEvent,
} from '@claw/shared-types';

import { HIGHLIGHT_TERMINAL_JOB_STATUSES } from '@/constants/highlight.constants';

/**
 * One SSE `data:` payload. Anything that is not an envelope of a known type for this job is dropped.
 * The server is the contract; this only keeps a broken frame from breaking the page.
 */
export function parseHighlightStreamEvent(raw: string, jobId: string): HighlightStreamEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const frame = value as Record<string, unknown>;
  const isKnown = Object.values(HighlightEventType).some((type) => type === frame['type']);
  const hasData = typeof frame['data'] === 'object' && frame['data'] !== null;
  return isKnown && hasData && typeof frame['seq'] === 'number' && frame['jobId'] === jobId
    ? (value as HighlightStreamEvent)
    : null;
}

/** A snapshot always replaces the state; any other frame must be newer than the last one applied. */
export function isFreshHighlightEvent(event: HighlightStreamEvent, lastSeq: number): boolean {
  return event.type === HighlightEventType.JOB_SNAPSHOT || event.seq > lastSeq;
}

function applyStageProgress(
  job: HighlightJobDetail,
  data: HighlightStageProgressData,
): HighlightJobDetail {
  const known = job.stages.find((stage) => stage.stage === data.stage);
  const next: HighlightStageView = {
    errorCode: null,
    startedAt: null,
    finishedAt: null,
    ...known,
    stage: data.stage,
    status: data.status,
    unitsDone: data.unitsDone,
    unitsTotal: data.unitsTotal,
  };
  return {
    ...job,
    currentStage: data.stage,
    progressPercent: Math.max(job.progressPercent, data.progressPercent),
    stages:
      known === undefined
        ? [...job.stages, next]
        : job.stages.map((stage) => (stage.stage === data.stage ? next : stage)),
  };
}

/** The job after one frame. Frames about clips, uploads and activity leave the job unchanged. */
export function applyHighlightEventToJob(
  job: HighlightJobDetail | undefined,
  event: HighlightStreamEvent,
): HighlightJobDetail | undefined {
  if (event.type === HighlightEventType.JOB_SNAPSHOT) {
    return event.data.job;
  }
  if (job === undefined) {
    return job;
  }
  if (event.type === HighlightEventType.JOB_STATUS) {
    return { ...job, ...event.data };
  }
  if (event.type === HighlightEventType.STAGE_PROGRESS) {
    return applyStageProgress(job, event.data);
  }
  if (event.type === HighlightEventType.BILLING_UPDATED) {
    return { ...job, ...event.data };
  }
  return job;
}

export function isHighlightJobTerminal(job: HighlightJobDetail): boolean {
  return HIGHLIGHT_TERMINAL_JOB_STATUSES.has(job.status);
}

/** True when a frame means the clip list changed and must be read again. */
/** A status frame that ends the job. */
export function isHighlightEndEvent(event: HighlightStreamEvent): boolean {
  return (
    event.type === HighlightEventType.JOB_STATUS &&
    HIGHLIGHT_TERMINAL_JOB_STATUSES.has(event.data.status)
  );
}

export function changesHighlightClips(event: HighlightStreamEvent): boolean {
  return (
    event.type === HighlightEventType.CLIP_UPDATED ||
    event.type === HighlightEventType.PUBLICATION_UPDATED ||
    event.type === HighlightEventType.JOB_STATUS
  );
}
