// Slice D backend 3 — OCR pipeline utility (wraps tesseract.js).
//
// This is the ONLY file in claw-file-service permitted to import tesseract.js
// directly (third-party isolation rule). The utility exposes a single
// extractTextFromImage entry-point that:
//
//   1. Lazily spins up a singleton scheduler with N tesseract workers (N is
//      bounded by OCR_WORKER_THREADS in AppConfig). The scheduler load-balances
//      jobs across the workers and is shared by every call.
//   2. Races the pool start-up, then the recognize job, against a configurable
//      timeout. A pool that did not start is dropped; after a slow job the
//      worker stays alive in the pool for the next call.
//   3. Computes a normalised confidence (0..1) as the mean of all word-level
//      confidence scores in the page. Falls back to the page-level confidence
//      if no words were detected. Returns the value even when below the
//      caller's minimum — the manager decides what to do with low-confidence
//      OCR text (e.g. still chunk it but flag it in metadata).
//
// All gated behind AppConfig.OCR_ENABLED at the call site. This module does
// not consult config — it is a pure function library.

import { Logger } from '@nestjs/common';
import { createScheduler, createWorker, type Scheduler } from 'tesseract.js';
import { type OcrExtractionOptions, type OcrExtractionResult } from '../types/ocr.types';

const logger = new Logger('OcrParserUtility');

// The PROMISE is cached, not the finished pool (2026-11-30). Building takes seconds, and images
// uploaded together each built their own pool while the first was still starting: every pool but
// the last was never terminated, and four uploads of one 236 KB image left eight tesseract workers
// and took the service from 200 MiB to 1,657 MiB.
let cachedScheduler: Promise<Scheduler> | undefined;
let cachedWorkerCount = 0;

function getScheduler(
  workerCount: number,
  language: string,
  timeoutMs: number,
): Promise<Scheduler> {
  if (cachedScheduler && cachedWorkerCount === workerCount) {
    return cachedScheduler;
  }
  const scheduler = createScheduler();
  const starting = buildScheduler(scheduler, workerCount, language);
  const building = runWithTimeout(starting, timeoutMs).catch((error: unknown) => {
    // Stops the workers already in the pool, and the pool itself if it finishes starting late.
    void scheduler.terminate();
    void starting.then((late) => late.terminate()).catch(() => undefined);
    // A pool that failed to start is not kept: the next image builds one again.
    if (cachedScheduler === building) {
      cachedScheduler = undefined;
      cachedWorkerCount = 0;
    }
    throw error;
  });
  cachedScheduler = building;
  cachedWorkerCount = workerCount;
  return building;
}

async function buildScheduler(
  scheduler: Scheduler,
  workerCount: number,
  language: string,
): Promise<Scheduler> {
  logger.debug(
    `buildScheduler: building scheduler workers=${String(workerCount)} language=${language}`,
  );
  for (let i = 0; i < workerCount; i += 1) {
    // tesseract.js rejects the failing job's own promise AND, with no
    // errorHandler, re-throws the same error from inside its worker message
    // listener — outside any promise chain we await, so it reaches Node as an
    // uncaught exception and crashes the whole process (`app crashed` in
    // nodemon; every request in flight dropped). A worker asked to OCR a PDF
    // it cannot decode ("Pdf reading is not supported") hits exactly this.
    // An errorHandler here makes tesseract.js log-and-continue instead of
    // re-throwing; extractTextFromImage's own catch below still sees the job
    // rejection and reports it the normal way.
    // A failed start (the language data cannot be downloaded) reaches only the errorHandler:
    // tesseract.js 7 never settles createWorker for it, so the handler has to reject for us.
    let failStart: (reason: Error) => void = () => undefined;
    const startFailed = new Promise<never>((_, reject) => {
      failStart = reject;
    });
    const created = createWorker(language, undefined, {
      errorHandler: (workerError: unknown) => {
        logger.error(
          `getScheduler: tesseract worker reported an error outside its job promise — ${String(workerError)}`,
        );
        failStart(new Error(`OCR worker failed: ${String(workerError)}`));
      },
    });
    const worker = await Promise.race([created, startFailed]);
    scheduler.addWorker(worker);
  }
  return scheduler;
}

function computeAverageConfidence(
  pageConfidence: number,
  words: Array<{ confidence: number }>,
): number {
  if (words.length === 0) {
    return Math.max(0, Math.min(1, pageConfidence / 100));
  }
  const total = words.reduce((acc, w) => acc + w.confidence, 0);
  const mean = total / words.length;
  // Tesseract.js reports confidence on a 0..100 scale. Clamp to the [0,1]
  // fraction the caller expects.
  return Math.max(0, Math.min(1, mean / 100));
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`OCR timed out after ${String(timeoutMs)}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function extractTextFromImage(
  filePathOrBuffer: string | Buffer,
  mimeType: string,
  opts: OcrExtractionOptions,
): Promise<OcrExtractionResult> {
  const start = Date.now();
  logger.debug(
    `extractTextFromImage: mimeType=${mimeType} language=${opts.language} timeoutMs=${String(opts.timeoutMs)} workers=${String(opts.workerThreads)}`,
  );
  try {
    const scheduler = await getScheduler(opts.workerThreads, opts.language, opts.timeoutMs);
    const job = scheduler.addJob('recognize', filePathOrBuffer);
    const result = await runWithTimeout(job, opts.timeoutMs);
    const page = result.data;
    const allWords = (page.blocks ?? []).flatMap((b) =>
      b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)),
    );
    const confidence = computeAverageConfidence(page.confidence, allWords);
    const durationMs = Date.now() - start;
    logger.debug(
      `extractTextFromImage: completed chars=${String(page.text.length)} confidence=${confidence.toFixed(2)} durationMs=${String(durationMs)}`,
    );
    if (confidence < opts.confidenceMin) {
      logger.warn(
        `extractTextFromImage: low confidence ${confidence.toFixed(2)} < ${opts.confidenceMin.toFixed(2)} (caller may discard)`,
      );
    }
    return { text: page.text, confidence, durationMs };
  } catch (error) {
    const durationMs = Date.now() - start;
    logger.error(
      `extractTextFromImage: failed mimeType=${mimeType} durationMs=${String(durationMs)} — ${(error as Error).message}`,
    );
    throw error;
  }
}

// Test-only — lets unit tests reset the singleton worker pool between cases.
export async function __resetOcrSchedulerForTests(): Promise<void> {
  if (cachedScheduler) {
    const scheduler = await cachedScheduler.catch(() => null);
    await scheduler?.terminate();
  }
  cachedScheduler = undefined;
  cachedWorkerCount = 0;
}
