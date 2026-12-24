import { HttpStatus } from '@nestjs/common';

import {
  ARCHIVE_EXPANSION_MAX_WAIT_MS,
  ARCHIVE_EXPANSION_SLOTS,
  CONTENT_READ_BUDGET_BYTES,
  CONTENT_READ_MAX_WAIT_MS,
  PAGE_READ_MAX_WAIT_MS,
  PAGE_READ_SLOTS,
  REQUEST_BODY_BUDGET_BYTES,
  REQUEST_BODY_BYPASS_BYTES,
  REQUEST_BODY_MAX_WAIT_MS,
  VIDEO_FRAME_SLOT_MAX_WAIT_MS,
  VIDEO_FRAME_SLOTS,
  WHOLE_FILE_MEMORY_BUDGET_BYTES,
  WHOLE_FILE_MEMORY_BYPASS_BYTES,
  WHOLE_FILE_MEMORY_MAX_WAIT_MS,
} from '../constants/whole-file-memory.constants';
import { PAGE_READER_BUSY_CODE } from '../../modules/files/constants/link-file.constants';
import { BusinessException } from '../errors';
import { SCAN_STREAM_MAX_CONCURRENT } from '../../modules/files/constants/scan-stream.constants';
import { ByteBudget } from './byte-budget.utility';
import { ConcurrencyGate } from './concurrency-gate.utility';

/**
 * The one budget every piece of work on a whole uploaded file shares: finishing an upload (reading
 * the pieces, the checks, the database write) and extracting its text. See
 * `whole-file-memory.constants.ts` for why.
 */
export const wholeFileMemoryBudget = new ByteBudget(
  WHOLE_FILE_MEMORY_BUDGET_BYTES,
  WHOLE_FILE_MEMORY_BYPASS_BYTES,
  WHOLE_FILE_MEMORY_MAX_WAIT_MS,
);

/*
 * The bounds below are separate on purpose. A holder of one may wait for the shared budget above
 * (a large upload body, the files inside an archive), and nothing holding the shared budget ever
 * waits for one of these, so they cannot lock each other.
 */

/** Held while one internal content answer is read and sent. */
export const contentReadBudget = new ByteBudget(
  CONTENT_READ_BUDGET_BYTES,
  WHOLE_FILE_MEMORY_BYPASS_BYTES,
  CONTENT_READ_MAX_WAIT_MS,
);

/** Held from before a large request body is read until its response closes. */
export const requestBodyBudget = new ByteBudget(
  REQUEST_BODY_BUDGET_BYTES,
  REQUEST_BODY_BYPASS_BYTES,
  REQUEST_BODY_MAX_WAIT_MS,
);

/** Counted slots: every task weighs 1. */
export const archiveExpansionSlots = new ByteBudget(
  ARCHIVE_EXPANSION_SLOTS,
  0,
  ARCHIVE_EXPANSION_MAX_WAIT_MS,
);

/**
 * Each web page reader is a worker thread with its own memory, so the count must hold: a page that
 * has waited too long is refused, not started.
 */
export const pageReadSlots = new ByteBudget(
  PAGE_READ_SLOTS,
  0,
  PAGE_READ_MAX_WAIT_MS,
  () =>
    new BusinessException(
      'Too many web pages are being read right now.',
      PAGE_READER_BUSY_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    ),
);

export const videoFrameSlots = new ByteBudget(VIDEO_FRAME_SLOTS, 0, VIDEO_FRAME_SLOT_MAX_WAIT_MS);

/**
 * Stream scans (`POST /internal/files/scan-stream`) running at once. They hold no file in memory, so they do
 * not draw on the budgets above; they are bounded by what clamd can take, and a third is refused, not queued.
 */
export const scanStreamSlots = new ConcurrencyGate(SCAN_STREAM_MAX_CONCURRENT);
