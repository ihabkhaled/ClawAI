import { describe, expect, it, vi } from 'vitest';

import { StreamCancellationService } from '../../chat-messages/services/stream-cancellation.service';
import { FILE_STEP_LABELS } from '../constants/file-step-labels.constants';
import { FileStepName } from '../enums/file-step-name.enum';
import { currentFileJob, openFileJob, runFileJob } from '../utilities/file-job.utility';
import { fileStepLabel } from '../utilities/file-step-label.utility';

const LOCALES = [
  'ar',
  'de',
  'en',
  'es',
  'fa',
  'fr',
  'hi',
  'it',
  'ja',
  'pt',
  'ru',
  'th',
  'zh',
] as const;

function registry(): StreamCancellationService {
  const redis = { set: async () => 'OK', del: async () => 0, eval: async () => 1 };
  const subscriber = { onMessage: vi.fn(), onReady: vi.fn(), subscribe: vi.fn() };
  return new StreamCancellationService(redis as never, subscriber as never);
}

/** The real steps of a file turn reach the progress panel: reading, making, checking. */
describe('the steps of a file job', () => {
  it('says reading when the work starts, then moves on step by step, and settles the last one', () => {
    const told: string[] = [];
    const job = openFileJob(undefined, '', 1000, (step, state) => told.push(`${step}:${state}`));

    job.start();
    job.start();
    job.step(FileStepName.MAKING);
    job.step(FileStepName.MAKING);
    job.step(FileStepName.CHECKING);
    job.close();

    expect(told).toEqual([
      'reading:active',
      'reading:completed',
      'making:active',
      'making:completed',
      'checking:active',
      'checking:completed',
    ]);
  });

  it('says nothing for a turn that never turns out to be file work', () => {
    const told: string[] = [];
    const job = openFileJob(undefined, '', 1000, (step, state) => told.push(`${step}:${state}`));

    job.close();

    expect(told).toEqual([]);
  });

  it('leaves the last step open after a Stop: the reply of the Stop closes the panel', () => {
    const told: string[] = [];
    const running = registry();
    const job = openFileJob(running, 'thread-1', 1000, (step, state) =>
      told.push(`${step}:${state}`),
    );
    job.start();
    job.step(FileStepName.MAKING);
    running['abortLocal']('thread-1');
    job.close();

    expect(job.stopped()).toBe(true);
    expect(told.at(-1)).toBe('making:active');
  });

  it('is reached from the work through the current job', () => {
    const told: string[] = [];
    const job = openFileJob(undefined, '', 1000, (step, state) => told.push(`${step}:${state}`));

    runFileJob(job, () => currentFileJob()?.step(FileStepName.MAKING));

    expect(told).toEqual(['making:active']);
  });
});

describe('the words of the steps', () => {
  it.each(LOCALES)('exist in %s and differ from each other', (locale) => {
    const labels = Object.values(FileStepName).map((step) => fileStepLabel(step, locale));

    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.every((label) => label.length > 0)).toBe(true);
    expect(Object.keys(FILE_STEP_LABELS)).toContain(locale);
  });

  it('says what the step is in plain English', () => {
    expect(fileStepLabel(FileStepName.READING, 'en')).toBe('Reading your file');
    expect(fileStepLabel(FileStepName.MAKING, 'en')).toBe('Making the file');
    expect(fileStepLabel(FileStepName.CHECKING, 'en')).toBe('Checking the result');
  });
});
