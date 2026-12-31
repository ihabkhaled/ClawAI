import { FileAction, FileErrorCode, FileFormat, LinkFileFormat } from '@claw/shared-types';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { FileStillRunningError } from '../../../common/errors';
import { LinkFileClient } from '../../chat-messages/clients/link-file.client';
import { FileGenerationDispatchManager } from '../../chat-messages/managers/file-generation-dispatch.manager';
import { StreamCancellationService } from '../../chat-messages/services/stream-cancellation.service';
import { FileTransformClient } from '../clients/file-transform.client';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTransformRequest } from '../types/file-transform.types';
import { openFileJob, runFileJob } from '../utilities/file-job.utility';
import { endedByStop, reply } from '../utilities/file-turn-outcome.utility';
import { failureText, fileTurnReply } from '../utilities/file-turn-reply.utility';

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

/** The real registry of running work; Redis only remembers, as it does with one replica. */
function registry(): StreamCancellationService {
  const redis = { set: async () => 'OK', del: async () => 0, eval: async () => 1 };
  const subscriber = { onMessage: vi.fn(), onReady: vi.fn(), subscribe: vi.fn() };
  return new StreamCancellationService(redis as never, subscriber as never);
}

const pressStop = (running: StreamCancellationService): void => running['abortLocal']('thread-1');

type Sent = { signal: AbortSignal; timeout: number };

/** A service that works until its caller hangs up; the user presses Stop meanwhile. */
function stoppedMeanwhile(running: StreamCancellationService) {
  return (_url: string, _body: unknown, { signal }: Sent): Promise<never> =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () =>
        reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' })),
      );
      pressStop(running);
    });
}

const request: FileTransformRequest = {
  userId: 'user-1',
  reservation: { userMessageId: 'row-1', operationIndex: 0, regenerateCounter: 0 },
  action: FileAction.CONVERT,
  sources: [{ fileId: 'up-1' }],
  outputFormats: [FileFormat.PDF, FileFormat.PNG],
  ops: [],
};
const done = (format: string): object => ({
  results: [{ format, ok: true, outputs: [{ fileId: `made-${format}`, filename: `a.${format}` }] }],
});

beforeEach(() => {
  vi.clearAllMocks();
  httpPost.mockReset();
  httpRequest.mockResolvedValue({
    ok: true,
    status: 200,
    data: { engines: ['pdf'], maxFormats: 4, maxWaitMsPerFormat: 200_000 },
  });
});

describe('the Stop of a file job', () => {
  it('leaves the key of a turn that is no file work, and gives it back after one that is', () => {
    const running = registry();
    const job = openFileJob(running, 'thread-1', 1_000);

    expect(running.getController('thread-1')).toBeUndefined();
    job.start();
    expect(running.getController('thread-1')).toBeDefined();
    job.close();

    expect(running.getController('thread-1')).toBeUndefined();
  });

  it('ends on the user, not on a newer answer in the same chat', () => {
    const running = registry();
    const job = openFileJob(running, 'thread-1', 1_000);
    job.start();

    running.register('thread-1');

    expect(job.stopped()).toBe(false);
  });

  it('cancels the open conversion, keeps the finished file and starts no other', async () => {
    const running = registry();
    const job = openFileJob(running, 'thread-1', 540_000);
    job.start();
    httpPost.mockResolvedValueOnce(done('pdf'));
    // Hanging up is what makes file-service end the job and give its slot back.
    httpPost.mockImplementationOnce(stoppedMeanwhile(running));

    const formats = [FileFormat.PDF, FileFormat.PNG, FileFormat.JPG];
    const results = await runFileJob(job, () =>
      new FileTransformClient().run({ ...request, outputFormats: formats }),
    );

    expect(httpPost).toHaveBeenCalledTimes(2);
    expect(results).toMatchObject([
      { format: 'pdf', ok: true },
      { format: 'png', ok: false, errorParams: { reason: 'stopped' } },
      { format: 'jpg', ok: false, errorParams: { reason: 'stopped' } },
    ]);
  });

  it('asks for nothing once it was pressed, and says so in the language of the turn', async () => {
    const running = registry();
    const job = openFileJob(running, 'thread-1', 540_000);
    job.start();
    pressStop(running);

    const results = await runFileJob(job, () => new FileTransformClient().run(request));

    expect(httpPost).not.toHaveBeenCalled();
    expect(results.map((result) => result.ok)).toEqual([false, false]);
    expect(failureText(FileErrorCode.TIMEOUT, 'it', { reason: 'stopped' })).toBe(
      FILE_TURN_REPLIES.it.stopped,
    );
  });

  it('reaches the fetch of a link too', async () => {
    const job = openFileJob(registry(), 'thread-1', 50_000);
    job.start();
    httpRequest.mockResolvedValue({ ok: true, data: { code: 'FAILED', sourceName: '' } });
    const call = {
      userId: 'user-1',
      format: LinkFileFormat.PNG,
      url: 'https://a.test/x',
      reservation: null,
    };

    await runFileJob(job, () => new LinkFileClient().deliver(call, 90_000));

    const sent = httpRequest.mock.calls.at(-1)?.at(0) as { signal: AbortSignal; timeoutMs: number };
    expect(sent.signal).toBe(job.signal);
    expect(sent.timeoutMs).toBeLessThanOrEqual(50_000);
  });
});

describe('the time a turn may take', () => {
  it('is shared by all formats, and what is finished by then is handed over', async () => {
    vi.useFakeTimers();
    const job = openFileJob(undefined, 'thread-1', 250_000);
    job.start();
    httpPost.mockImplementation(async (_url: string, body: FileTransformRequest) => {
      vi.setSystemTime(Date.now() + 150_000);
      return done(String(body.outputFormats[0]));
    });

    const formats = [FileFormat.PDF, FileFormat.PNG, FileFormat.JPG];
    const results = await runFileJob(job, () =>
      new FileTransformClient().run({ ...request, outputFormats: formats }),
    );
    vi.useRealTimers();

    const waits = httpPost.mock.calls.map((call) => (call.at(2) as Sent).timeout);
    expect(waits).toEqual([200_000, 100_000]);
    expect(results.map((result) => result.ok)).toEqual([true, true, false]);
  });

  it('a conversion an earlier delivery is still at is waited for, not refused', async () => {
    const running = { ok: false, errorCode: 'BUSY', errorParams: { reason: 'already_running' } };
    httpPost.mockResolvedValue({ results: [{ format: 'pdf', ...running }] });

    const error = await new FileTransformClient()
      .run({ ...request, locale: 'fr' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(FileStillRunningError);
    expect(error).toMatchObject({ notFinished: FILE_TURN_REPLIES.fr.notFinished });
  });
});

describe('what a stopped turn says', () => {
  it.each([
    ['a file that was finished', { deliveredFileIds: ['made-1'] }],
    ['the account of files that were deleted', { fileDelete: { status: 'DELETED', items: [] } }],
  ])('keeps %s', (_name, metadata) => {
    const made = reply(fileTurnReply('Done.', 0, metadata));

    expect(endedByStop(made, 'en', 0)).toBe(made);
  });

  it.each([
    ['work that has not started', { kind: FileTurnOutcomeKind.WORK, work: {}, fileIds: [] }],
    ['a failure caused by the Stop', reply(fileTurnReply('The file could not be made.', 0))],
    ['nothing', { kind: FileTurnOutcomeKind.NONE, fileIds: [] }],
  ])('says it was stopped for %s', (_name, outcome) => {
    expect(endedByStop(outcome as never, 'es', 0)).toMatchObject({
      kind: FileTurnOutcomeKind.REPLY,
      reply: { response: { content: FILE_TURN_REPLIES.es.stopped } },
    });
  });
});

describe('a Stop while a file is written', () => {
  function lane(finishReason: string, running = registry()) {
    const settleFeature = vi.fn(async (..._call: unknown[]) => {});
    const generate = vi.fn(async () => 'gen-1');
    const manager = new FileGenerationDispatchManager(
      { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never,
      {
        reserveFeature: async () => ({ allowed: true, reservationId: 'slot-1', existing: null }),
        settleFeature,
        allowedAutomaticModels: async (_userId: string, models: unknown[]) => models,
      } as never,
      { resolve: async () => [{ provider: 'OLLAMA', model: 'm' }] } as never,
      undefined,
      vi.fn(async () => ({
        content: '{"type":"qr","text":"https://a.test"}',
        provider: 'OLLAMA',
        model: 'm',
        latencyMs: 1,
        usedFallback: false,
        finishReason,
      })) as never,
      { generate } as never,
      undefined,
      new FileTransformClient(),
      running,
    );
    const fileWork = {
      format: 'PNG',
      kind: FileGenerationKind.VISUAL,
      request: 'a code for my site',
      locale: 'en',
      notes: [],
      operationIndex: 0,
    };
    const row = { id: 'row-1', threadId: 'thread-1', role: 'USER', content: 'code', metadata: {} };
    const context = { userId: 'user-1', threadMessages: [row], memories: [], fileWork };
    const write = () => manager.callFileGenerationService(context as never, Date.now(), false);
    return { write, settleFeature, generate, running };
  }

  it('gives the slot back as stopped, which never counts as a failed file', async () => {
    const { write, settleFeature, generate } = lane('cancelled');

    const answer = await write();

    expect(answer.fileGenerationId).toBeUndefined();
    expect(generate).not.toHaveBeenCalled();
    expect(httpPost).not.toHaveBeenCalled();
    expect(settleFeature.mock.calls).toEqual([['slot-1', 'RELEASE', { reason: 'CANCELLED' }]]);
  });

  it('also reaches the converter that turns the written text into the file', async () => {
    const { write, settleFeature, running } = lane('stop');
    httpPost.mockImplementation(stoppedMeanwhile(running));

    const answer = await write();

    expect(answer.fileTurnMetadata).not.toMatchObject({ deliveredFileIds: expect.anything() });
    expect(settleFeature.mock.calls).toEqual([['slot-1', 'RELEASE', { reason: 'CANCELLED' }]]);
  });

  it('31 QR codes in a row are 31 files, not 31 failures', async () => {
    const { write, settleFeature } = lane('stop');
    httpPost.mockResolvedValue(done('png'));

    for (let made = 0; made < 31; made += 1) {
      await write();
    }

    expect(httpPost).toHaveBeenCalledTimes(31);
    expect(settleFeature).not.toHaveBeenCalled();
  });
});
