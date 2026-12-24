import { FileAction, FileFormat } from '@claw/shared-types';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { StreamCancellationService } from '../../chat-messages/services/stream-cancellation.service';
import { FileTransformClient } from '../clients/file-transform.client';
import type { FileTransformRequest } from '../types/file-transform.types';
import { openFileJob, runFileJob } from '../utilities/file-job.utility';

vi.mock('../../../common/utilities', async (original) => ({
  ...(await original<object>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service unit-test',
}));
vi.mock('@claw/shared-utilities', async (original) => ({
  ...(await original<object>()),
  httpPost: vi.fn(),
}));
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_SERVICE_URL: 'https://files.test' }) },
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };
const { httpPost } = (await vi.importMock('@claw/shared-utilities')) as { httpPost: Mock };

const request: FileTransformRequest = {
  userId: 'user-1',
  reservation: { userMessageId: 'row-1', operationIndex: 0, regenerateCounter: 0 },
  action: FileAction.CONVERT,
  sources: [{ fileId: 'up-1' }],
  outputFormats: [FileFormat.WEBM],
  ops: [],
};

const made = {
  format: 'webm',
  ok: true,
  outputs: [{ fileId: 'made-1', filename: 'clip.webm', format: 'webm' }],
  lossNotes: [],
  missed: [],
};

function running(): StreamCancellationService {
  const redis = { set: async () => 'OK', del: async () => 0, eval: async () => 1 };
  const subscriber = { onMessage: vi.fn(), onReady: vi.fn(), subscribe: vi.fn() };
  return new StreamCancellationService(redis as never, subscriber as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  httpPost.mockReset();
});

describe('a Stop that arrives as the file is finished', () => {
  /** file-service had stored the file and used the slot when the hang-up reached it. */
  function stoppedAtTheEnd(registry: StreamCancellationService) {
    return (_url: string, _body: unknown, { signal }: { signal: AbortSignal }): Promise<never> =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' })),
        );
        registry['abortLocal']('thread-1');
      });
  }

  it('hands over the file that file-service says it made, not "stopped, no file"', async () => {
    const registry = running();
    const job = openFileJob(registry, 'thread-1', 540_000);
    job.start();
    httpPost.mockImplementationOnce(stoppedAtTheEnd(registry));
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { engines: ['x'], maxFormats: 4, maxWaitMsPerFormat: 200_000, result: made },
    });

    const results = await runFileJob(job, () => new FileTransformClient().run(request));

    expect(results).toMatchObject([{ format: 'webm', ok: true }]);
  });

  it('still says stopped when file-service has no finished file for the slot', async () => {
    const registry = running();
    const job = openFileJob(registry, 'thread-1', 540_000);
    job.start();
    httpPost.mockImplementationOnce(stoppedAtTheEnd(registry));
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { engines: ['x'], maxFormats: 4, maxWaitMsPerFormat: 200_000, result: null },
    });

    const results = await runFileJob(job, () => new FileTransformClient().run(request));

    expect(results).toMatchObject([{ ok: false, errorParams: { reason: 'stopped' } }]);
  });
});

describe('the steps told while the converter works', () => {
  it('says making while the job runs and checking once its results are back', async () => {
    const told: string[] = [];
    const job = openFileJob(undefined, '', 540_000, (step, state) => told.push(`${step}:${state}`));
    job.start();
    httpRequest.mockResolvedValue({
      ok: true,
      status: 200,
      data: { engines: ['x'], maxFormats: 4, maxWaitMsPerFormat: 200_000 },
    });
    httpPost.mockImplementationOnce(async () => {
      told.push('(converter works)');
      return { results: [made] };
    });

    await runFileJob(job, () => new FileTransformClient().run(request));
    job.close();

    expect(told).toEqual([
      'reading:active',
      'reading:completed',
      'making:active',
      '(converter works)',
      'making:completed',
      'checking:active',
      'checking:completed',
    ]);
  });
});
