import {
  VIDEO_PROJECT_ACTIVE_STATUSES,
  VIDEO_PROJECT_ISOLATE_CLOSE,
  VIDEO_PROJECT_LTR_ISOLATE_OPEN,
  VIDEO_PROJECT_I18N_ROOT,
  VIDEO_PROJECT_NON_RETRYABLE_ERRORS,
  VIDEO_PROJECT_PERCENT_MAX,
  VIDEO_PROJECT_READ_FAILURE_BY_CODE,
  VIDEO_PROJECT_SECONDS_PER_MINUTE,
} from '@/constants/video-project.constants';
import {
  VideoProjectErrorCode,
  VideoProjectReadFailure,
  VideoProjectStatus,
  VideoProjectStepStatus,
} from '@/enums/video-project.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type {
  VideoProjectPriceLine,
  VideoProjectPriceView,
  VideoProjectQueueLine,
  VideoProjectStepView,
  VideoProjectView,
} from '@/types/video-project.types';
import { formatMicroUsd } from '@/utilities/credit.utility';

const clampPercent = (value: number): number =>
  Math.min(VIDEO_PROJECT_PERCENT_MAX, Math.max(0, Number.isFinite(value) ? value : 0));

export function isVideoProjectActive(status: VideoProjectStatus): boolean {
  return VIDEO_PROJECT_ACTIVE_STATUSES.has(status);
}

export function getVideoProjectProgressPercent(project: VideoProjectView): number {
  if (project.status === VideoProjectStatus.COMPLETED) {
    return VIDEO_PROJECT_PERCENT_MAX;
  }
  if (project.steps.length === 0) {
    return 0;
  }
  const total = project.steps.reduce((sum, step) => sum + stepWeight(step), 0);
  return Math.round(clampPercent((total / project.steps.length) * VIDEO_PROJECT_PERCENT_MAX));
}

function stepWeight(step: VideoProjectStepView): number {
  if (
    step.status === VideoProjectStepStatus.DONE ||
    step.status === VideoProjectStepStatus.SKIPPED
  ) {
    return 1;
  }
  if (step.status === VideoProjectStepStatus.RUNNING) {
    return clampPercent(step.percent ?? 0) / VIDEO_PROJECT_PERCENT_MAX;
  }
  return 0;
}

export function resolveVideoProjectReadFailure(error: unknown): VideoProjectReadFailure {
  const code = error instanceof ApiClientError ? (error.code ?? '') : '';
  return VIDEO_PROJECT_READ_FAILURE_BY_CODE[code] ?? VideoProjectReadFailure.TEMPORARY;
}

export function resolveVideoProjectErrorCode(
  code: VideoProjectErrorCode | string | null | undefined,
): VideoProjectErrorCode {
  return (
    Object.values(VideoProjectErrorCode).find((known) => known === code) ??
    VideoProjectErrorCode.UNKNOWN
  );
}

export function getVideoProjectErrorKey(code: VideoProjectErrorCode | null): string {
  return `${VIDEO_PROJECT_I18N_ROOT}.errors.${resolveVideoProjectErrorCode(code)}`;
}

/** Title and hint of a failed project. The plan limit reuses the chat's own limit words. */
export function getVideoProjectErrorTextKeys(code: VideoProjectErrorCode | null): {
  titleKey: string;
  hintKey: string;
} {
  if (code === VideoProjectErrorCode.PLAN_LIMIT) {
    return { titleKey: 'chat.limits.planUsageTitle', hintKey: 'chat.limits.planUsageBody' };
  }
  const key = getVideoProjectErrorKey(code);
  return { titleKey: `${key}.title`, hintKey: `${key}.hint` };
}

export function canRetryVideoProject(project: VideoProjectView): boolean {
  if (project.status === VideoProjectStatus.CANCELLED) {
    return true;
  }
  if (project.status !== VideoProjectStatus.FAILED) {
    return false;
  }
  return !VIDEO_PROJECT_NON_RETRYABLE_ERRORS.has(resolveVideoProjectErrorCode(project.errorCode));
}

export function formatVideoProjectDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / VIDEO_PROJECT_SECONDS_PER_MINUTE);
  const rest = whole % VIDEO_PROJECT_SECONDS_PER_MINUTE;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function isPositiveWholeNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** A money amount that stays left-to-right when it is put inside translated text. */
export function formatVideoProjectAmount(micros: number, locale: string): string {
  return `${VIDEO_PROJECT_LTR_ISOLATE_OPEN}${formatMicroUsd(micros, locale)}${VIDEO_PROJECT_ISOLATE_CLOSE}`;
}

/** The price of a video as one line: "Included in your plan", "About $1.50" (an estimate) or the amount alone. */
export function getVideoProjectPriceLine(
  price: VideoProjectPriceView | null,
  locale: string,
): VideoProjectPriceLine {
  if (price === null) {
    return { key: `${VIDEO_PROJECT_I18N_ROOT}.price.included`, amount: null };
  }
  return {
    key: price.isEstimate ? `${VIDEO_PROJECT_I18N_ROOT}.price.estimate` : null,
    amount: formatVideoProjectAmount(price.micros, locale),
  };
}

/** The line above the progress bar: the place in the queue while waiting, else the percent done. */
export function getVideoProjectQueueLine(project: VideoProjectView): VideoProjectQueueLine {
  const position = project.queuePosition;
  if (project.status === VideoProjectStatus.QUEUED && isPositiveWholeNumber(position)) {
    return position === 1
      ? { key: `${VIDEO_PROJECT_I18N_ROOT}.queue.next`, params: {} }
      : { key: `${VIDEO_PROJECT_I18N_ROOT}.queue.position`, params: { position } };
  }
  return {
    key: `${VIDEO_PROJECT_I18N_ROOT}.progress.percent`,
    params: { percent: getVideoProjectProgressPercent(project) },
  };
}
