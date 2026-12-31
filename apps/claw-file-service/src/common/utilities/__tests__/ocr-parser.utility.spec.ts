import { type Mock, vi } from 'vitest';
// Slice D — OCR parser utility unit tests.
//
// tesseract.js is mocked because (a) booting a real worker pool is slow in
// unit tests and (b) we want deterministic recognise results to assert on.
// The mock provides createScheduler + createWorker and tracks calls so we can
// verify worker count, language, timeout behaviour, and confidence math.

import type { OcrExtractionOptions } from '../../types/ocr.types';
import { __resetOcrSchedulerForTests, extractTextFromImage } from '../ocr-parser.utility';

const recognizeJobs: Array<{
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}> = [];

const addWorker = vi.fn();
const terminate = vi.fn(async () => {});
const addJob = vi.fn();

const buildRecognizeResult = (
  text: string,
  wordConfidences: number[],
  pageConfidence?: number,
): unknown => ({
  data: {
    text,
    confidence: pageConfidence ?? 100,
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                words: wordConfidences.map((c) => ({ confidence: c })),
              },
            ],
          },
        ],
      },
    ],
  },
});

vi.mock('tesseract.js', () => {
  return {
    createScheduler: vi.fn(() => ({
      addWorker,
      addJob,
      terminate,
    })),
    createWorker: vi.fn(async () => ({ id: 'mock-worker' })),
  };
});

const tesseract = (await vi.importMock('tesseract.js')) as {
  createScheduler: Mock;
  createWorker: Mock;
};

const DEFAULT_OPTS: OcrExtractionOptions = {
  language: 'eng',
  timeoutMs: 5_000,
  confidenceMin: 0.6,
  workerThreads: 2,
};

describe('extractTextFromImage', () => {
  beforeEach(async () => {
    await __resetOcrSchedulerForTests();
    recognizeJobs.length = 0;
    addWorker.mockClear();
    addJob.mockReset();
    tesseract.createScheduler.mockClear();
    tesseract.createWorker.mockClear();
  });

  it('returns the recognised text and a normalised mean confidence (0..1) for a PNG', async () => {
    addJob.mockImplementation(() =>
      Promise.resolve(buildRecognizeResult('Hello world', [95, 85, 90, 90])),
    );

    const result = await extractTextFromImage(
      Buffer.from('fake-png-bytes'),
      'image/png',
      DEFAULT_OPTS,
    );

    expect(result.text).toBe('Hello world');
    // Mean of [95,85,90,90] = 90 → confidence = 0.9
    expect(result.confidence).toBeCloseTo(0.9, 3);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(tesseract.createScheduler).toHaveBeenCalledTimes(1);
    expect(tesseract.createWorker).toHaveBeenCalledTimes(2);
    expect(tesseract.createWorker).toHaveBeenCalledWith(
      'eng',
      undefined,
      expect.objectContaining({ errorHandler: expect.any(Function) }),
    );
  });

  it('reuses the cached scheduler across calls with the same worker count', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('text', [80])));

    await extractTextFromImage(Buffer.from('a'), 'image/png', DEFAULT_OPTS);
    await extractTextFromImage(Buffer.from('b'), 'image/png', DEFAULT_OPTS);

    // Only built once even though we extracted twice.
    expect(tesseract.createScheduler).toHaveBeenCalledTimes(1);
    expect(tesseract.createWorker).toHaveBeenCalledTimes(2);
  });

  // 2026-11-30: four images uploaded together built four pools (eight workers); three leaked.
  it('builds one pool when images arrive together, before the first pool is ready', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('text', [80])));

    await Promise.all(
      ['a', 'b', 'c', 'd'].map((name) =>
        extractTextFromImage(Buffer.from(name), 'image/png', DEFAULT_OPTS),
      ),
    );

    expect(tesseract.createScheduler).toHaveBeenCalledTimes(1);
    expect(tesseract.createWorker).toHaveBeenCalledTimes(2);
    expect(addJob).toHaveBeenCalledTimes(4);
  });

  it('builds a pool again after one failed to start', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('text', [80])));
    tesseract.createWorker.mockImplementationOnce(async () => {
      throw new Error('language data missing');
    });

    await expect(extractTextFromImage(Buffer.from('a'), 'image/png', DEFAULT_OPTS)).rejects.toThrow(
      'language data missing',
    );
    const result = await extractTextFromImage(Buffer.from('b'), 'image/png', DEFAULT_OPTS);

    expect(result.text).toBe('text');
    expect(tesseract.createScheduler).toHaveBeenCalledTimes(2);
  });

  it('throws a clear OCR-timeout error when recognise exceeds the configured timeout', async () => {
    // Never-resolving job so the timeout wins the race.
    addJob.mockImplementation(() => new Promise(() => {}));

    await expect(
      extractTextFromImage(Buffer.from('img'), 'image/png', {
        ...DEFAULT_OPTS,
        timeoutMs: 30,
      }),
    ).rejects.toThrow(/OCR timed out after 30ms/);
  });

  it('returns text with confidence below the minimum so the manager can flag it (no throw)', async () => {
    addJob.mockImplementation(() =>
      Promise.resolve(buildRecognizeResult('faint text', [40, 35, 30])),
    );

    const result = await extractTextFromImage(Buffer.from('img'), 'image/png', {
      ...DEFAULT_OPTS,
      confidenceMin: 0.7,
    });

    // Mean of [40,35,30] = 35 → 0.35, below the 0.7 threshold but still
    // returned so the caller can decide what to do.
    expect(result.text).toBe('faint text');
    expect(result.confidence).toBeCloseTo(0.35, 3);
    expect(result.confidence).toBeLessThan(0.7);
  });

  it('falls back to page-level confidence when no words were detected', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('', [], 72)));

    const result = await extractTextFromImage(Buffer.from('blank'), 'image/png', DEFAULT_OPTS);

    expect(result.text).toBe('');
    // pageConfidence=72 → 0.72.
    expect(result.confidence).toBeCloseTo(0.72, 3);
  });

  it('rethrows recognise errors with the original message', async () => {
    addJob.mockImplementation(() => Promise.reject(new Error('tesseract OOM')));

    await expect(
      extractTextFromImage(Buffer.from('img'), 'image/png', DEFAULT_OPTS),
    ).rejects.toThrow('tesseract OOM');
  });

  it('clamps confidence into [0,1] even when a malformed result exceeds 100', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('weird', [250])));

    const result = await extractTextFromImage(Buffer.from('img'), 'image/png', DEFAULT_OPTS);

    expect(result.confidence).toBeLessThanOrEqual(1);
    expect(result.confidence).toBeGreaterThanOrEqual(0);
    expect(result.confidence).toBe(1);
  });

  // Regression (live QA, 2026-09-23): a worker asked to OCR a file it cannot
  // decode — e.g. tesseract handed a PDF ("Pdf reading is not supported") —
  // rejects the job's own promise as expected, but tesseract.js's message
  // handler ALSO re-throws the same error synchronously when no errorHandler
  // is configured. That throw happens outside any promise chain we await, so
  // it reached Node as an uncaught exception and crashed the whole file
  // service (every request in flight dropped, not just the OCR job). The
  // worker must be built with an errorHandler that swallows it.
  it('gives every tesseract worker an errorHandler that never throws', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('ok', [90])));

    await extractTextFromImage(Buffer.from('img'), 'image/png', DEFAULT_OPTS);

    const workerOptions = tesseract.createWorker.mock.calls[0]?.[2] as {
      errorHandler: (error: unknown) => void;
    };
    expect(() => workerOptions.errorHandler('Pdf reading is not supported')).not.toThrow();
  });

  // 2026-12-31: without the language data tesseract.js never settles createWorker, so the picture
  // stayed "Processing" for ever and the cached promise blocked every later one.
  it('times out when the worker pool never finishes starting, then builds again', async () => {
    addJob.mockImplementation(() => Promise.resolve(buildRecognizeResult('text', [80])));
    tesseract.createWorker.mockImplementationOnce(() => new Promise(() => {}));
    const opts = { ...DEFAULT_OPTS, timeoutMs: 30 };

    await expect(extractTextFromImage(Buffer.from('a'), 'image/png', opts)).rejects.toThrow(
      /OCR timed out after 30ms/,
    );
    const result = await extractTextFromImage(Buffer.from('b'), 'image/png', opts);

    expect(result.text).toBe('text');
    expect(tesseract.createScheduler).toHaveBeenCalledTimes(2);
  });

  it('fails at once when a worker reports a startup error without settling', async () => {
    tesseract.createWorker.mockImplementationOnce(
      (_language: string, _oem: unknown, options: { errorHandler: (error: unknown) => void }) => {
        setTimeout(() => options.errorHandler('TypeError: fetch failed'), 0);
        return new Promise(() => {});
      },
    );

    await expect(extractTextFromImage(Buffer.from('a'), 'image/png', DEFAULT_OPTS)).rejects.toThrow(
      'fetch failed',
    );
    expect(terminate).toHaveBeenCalled();
  }, 2_000);
});
