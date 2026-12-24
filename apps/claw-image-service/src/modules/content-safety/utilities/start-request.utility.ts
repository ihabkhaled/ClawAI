import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpStatus } from '@nestjs/common';

import { BusinessException } from '../../../common/errors';
import { CONTENT_SAFETY_MESSAGES } from '../constants/content-safety.constants';
import { ContentSafetyCode } from '../enums/content-safety.enums';
import type { StartRequest, StartResponse } from '../types/start-request.types';

const startRequests = new AsyncLocalStorage<StartRequest>();

/** Middleware of the routes that start a media job: remembers when the caller asked and if it left. */
export function trackStartRequest(
  _request: unknown,
  response: StartResponse,
  next: () => void,
): void {
  const start: StartRequest = {
    receivedAt: Date.now(),
    callerGone: false,
    checked: false,
    response,
  };
  response.on('close', () => {
    start.callerGone ||= !response.writableFinished;
  });
  startRequests.run(start, next);
}

/**
 * The start request still waiting for its answer, before its content check. Undefined for background
 * work: a job that was already accepted has nobody left to disappoint.
 */
export function openStartRequest(): StartRequest | undefined {
  const start = startRequests.getStore();
  return start === undefined || start.checked || start.response.writableFinished
    ? undefined
    : start;
}

/**
 * Refuses a start whose caller has gone or whose time is over, before any row, hold or vendor call:
 * the caller has already told the user it failed, so nothing may be made or charged.
 */
export function assertStillWanted(start: StartRequest, deadlineMs: number): void {
  start.checked = true;
  if (start.callerGone || Date.now() - start.receivedAt >= deadlineMs) {
    throw new BusinessException(
      CONTENT_SAFETY_MESSAGES[ContentSafetyCode.CHECK_UNAVAILABLE],
      ContentSafetyCode.CHECK_UNAVAILABLE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
