import axios from 'axios';

import {
  VIDEO_PROJECT_ACTION_FAILURE_BY_CODE,
  VIDEO_PROJECT_API_PATHS,
  VIDEO_PROJECT_PERCENT_MAX,
  VIDEO_PROJECT_WIRE_ERROR,
  VIDEO_PROJECT_WIRE_KIND,
  VIDEO_PROJECT_WIRE_NOTICE,
  VIDEO_PROJECT_WIRE_STATUS,
  VIDEO_PROJECT_WIRE_STEP,
  VIDEO_PROJECT_WIRE_STEP_STATUS,
} from '@/constants/video-project.constants';
import {
  VideoProjectActionFailure,
  VideoProjectErrorCode,
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';
import type {
  VideoProjectFinalWire,
  VideoProjectRead,
  VideoProjectRefundWire,
  VideoProjectShotWire,
  VideoProjectStepWire,
  VideoProjectWire,
} from '@/types/video-project-api.types';
import type {
  VideoProjectFinalView,
  VideoProjectRefundView,
  VideoProjectShotView,
  VideoProjectStepView,
} from '@/types/video-project.types';

const NON_LETTERS = /[^a-z]/gu;

/** `NO_CREDIT`, `noCredit` and `no-credit` all read as `nocredit`. */
function wireWord(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replaceAll(NON_LETTERS, '');
}

function wholeNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null;
}

function toStep(step: VideoProjectStepWire): VideoProjectStepView[] {
  const key = VIDEO_PROJECT_WIRE_STEP[wireWord(step.key)];
  if (key === undefined) {
    return [];
  }
  const status =
    VIDEO_PROJECT_WIRE_STEP_STATUS[wireWord(step.status)] ?? VideoProjectStepStatus.PENDING;
  const percent = wholeNumber(step.percent);
  return [
    {
      key,
      status,
      ...(percent === null ? {} : { percent: Math.min(VIDEO_PROJECT_PERCENT_MAX, percent) }),
    },
  ];
}

function toShot(shot: VideoProjectShotWire): VideoProjectShotView[] {
  if (typeof shot.id !== 'string' || shot.id.length === 0) {
    return [];
  }
  const sourceHeight = wholeNumber(shot.sourceHeight);
  return [
    {
      id: shot.id,
      status:
        VIDEO_PROJECT_WIRE_STEP_STATUS[wireWord(shot.status)] ?? VideoProjectStepStatus.PENDING,
      ...(sourceHeight === null || sourceHeight === 0 ? {} : { sourceHeight }),
      drawnInstead: shot.drawnInstead === true,
      canRetry: shot.canRetry === true,
    },
  ];
}

function toRefund(
  refund: VideoProjectRefundWire | null | undefined,
): VideoProjectRefundView | null {
  if (!refund) {
    return null;
  }
  const micros = wholeNumber(refund.micros) ?? 0;
  const placeGivenBack = refund.placeGivenBack === true;
  return micros > 0 || placeGivenBack ? { micros, placeGivenBack } : null;
}

function toFinal(final: VideoProjectFinalWire | null | undefined): VideoProjectFinalView | null {
  if (!final) {
    return null;
  }
  const height = wholeNumber(final.height);
  const seconds = wholeNumber(final.seconds);
  return height === null || seconds === null ? null : { height, seconds };
}

/** An unknown error word is `unknown`, and a failed project with no word at all is `unknown` too. */
function toErrorCode(
  status: VideoProjectStatus,
  word: string | null | undefined,
): VideoProjectErrorCode | null {
  if (status !== VideoProjectStatus.FAILED) {
    return null;
  }
  return VIDEO_PROJECT_WIRE_ERROR[wireWord(word)] ?? VideoProjectErrorCode.UNKNOWN;
}

/**
 * The one reader of a project the server sent. An unknown status reads as "ready to start" only for a
 * draft word; any other unknown word reads as FAILED/unknown, so the card never invents a running state.
 */
export function toVideoProjectRead(wire: VideoProjectWire): VideoProjectRead {
  const status = VIDEO_PROJECT_WIRE_STATUS[wireWord(wire.status)] ?? VideoProjectStatus.FAILED;
  const priceMicros = wholeNumber(wire.price?.micros);
  const queuePosition = wholeNumber(wire.queuePosition);
  const final = toFinal(wire.final);
  const language = wire.captionsLanguage;
  const notice = VIDEO_PROJECT_WIRE_NOTICE[wireWord(wire.notice)];
  return {
    view: {
      id: wire.id,
      ...(wire.title ? { title: wire.title } : {}),
      kind: VIDEO_PROJECT_WIRE_KIND[wireWord(wire.kind)] ?? VideoProjectKind.FILMED,
      status,
      steps: (wire.steps ?? []).flatMap(toStep),
      shots: (wire.shots ?? []).flatMap(toShot),
      queuePosition: queuePosition !== null && queuePosition > 0 ? queuePosition : null,
      // 0 is "paid by the plan" (the Free drawn video), never "$0.00": the card then says it is included.
      price:
        priceMicros === null || priceMicros === 0
          ? null
          : { micros: priceMicros, isEstimate: wire.price?.isEstimate === true },
      errorCode: toErrorCode(status, wire.errorCode),
      ...(notice === undefined ? {} : { notice }),
      refund: toRefund(wire.refund),
      final,
      ...(language ? { captionsLanguage: language } : {}),
    },
    videoPath:
      status === VideoProjectStatus.COMPLETED && wire.videoFileId
        ? VIDEO_PROJECT_API_PATHS.videoFile(wire.videoFileId)
        : undefined,
    captionsPath:
      status === VideoProjectStatus.COMPLETED && language && wire.hasCaptions !== false
        ? VIDEO_PROJECT_API_PATHS.captions(wire.id)
        : undefined,
  };
}

export function isTerminalVideoProjectStatus(status: VideoProjectStatus): boolean {
  return (
    status === VideoProjectStatus.COMPLETED ||
    status === VideoProjectStatus.FAILED ||
    status === VideoProjectStatus.CANCELLED
  );
}

/**
 * How long to wait before reading the project again, or false to stop. A project is read again only while it
 * is queued or running, never after a failed read (the card then says the status is unknown) and never
 * past the poll cap, so a card cannot poll forever.
 */
export function getVideoProjectPollDelay(input: {
  status: VideoProjectStatus | undefined;
  polls: number;
  hasReadFailed: boolean;
  intervalMs: number;
  maxPolls: number;
}): number | false {
  if (input.hasReadFailed || input.polls >= input.maxPolls) {
    return false;
  }
  if (input.status !== VideoProjectStatus.QUEUED && input.status !== VideoProjectStatus.RUNNING) {
    return false;
  }
  return input.intervalMs;
}

/** The plain reason of a failed write: the server's `code` when it is one the card has a line for, else generic. */
export function readVideoProjectActionFailure(error: unknown): VideoProjectActionFailure {
  const data: unknown = axios.isAxiosError(error) ? error.response?.data : undefined;
  const code = typeof data === 'object' && data !== null ? Reflect.get(data, 'code') : undefined;
  return (
    (typeof code === 'string' ? VIDEO_PROJECT_ACTION_FAILURE_BY_CODE[code] : undefined) ??
    VideoProjectActionFailure.GENERIC
  );
}
