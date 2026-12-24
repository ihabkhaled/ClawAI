import { PaygCreditExhaustedError } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';
import { existsSync, type ReadStream } from 'node:fs';

import { vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { VideoFailureCode } from '../../../../common/enums';
import type { ExecuteVideoInput } from '../../types/video-generation.types';
import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';
import { OmniClipStore } from '../../utilities/omni-clip-store.utility';
import { VideoExecutionManager } from '../video-execution.manager';

const http = vi.hoisted(() => ({
  httpGet: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service tok',
}));
const upload = vi.hoisted(() => ({ uploadVideoClip: vi.fn() }));
const veo = vi.hoisted(() => ({ start: vi.fn(), poll: vi.fn(), download: vi.fn() }));

vi.mock('@common/utilities', () => http);
vi.mock('../../utilities/video-clip-upload.utility', () => upload);
vi.mock('../../constants/video-provider-clients.constants', () => ({
  geminiVeoClient: veo,
  xaiVideoClient: { start: vi.fn(), poll: vi.fn(), download: vi.fn() },
}));

const HOLD = {
  metered: true,
  reservationId: 'res-1',
  heldMicroUsd: 400_000,
  maxOutputTokens: 1,
  clamped: false,
  availableAfterMicroUsd: 0,
  reason: null,
};

class FastManager extends VideoExecutionManager {
  protected override sleep(): Promise<void> {
    return Promise.resolve();
  }
}

describe('VideoExecutionManager', () => {
  let payg: {
    reserve: ReturnType<typeof vi.fn>;
    finalize: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
  };
  let manager: FastManager;
  let cancelled: boolean;
  let input: ExecuteVideoInput;
  const onOperation = vi.fn();
  const onHoldReserved = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      FILE_SERVICE_URL: 'http://file.test',
    } as unknown as ReturnType<typeof AppConfig.get>);
    payg = {
      reserve: vi.fn().mockResolvedValue(HOLD),
      finalize: vi.fn().mockResolvedValue(undefined),
      release: vi.fn().mockResolvedValue(undefined),
    };
    const { settings, registry } = makeVideoLimits();
    manager = new FastManager(payg as never, registry, settings);
    cancelled = false;
    input = {
      generationId: 'gen-1',
      requestId: 'video:gen-1',
      userId: 'user-1',
      provider: 'VIDEO_GEMINI',
      model: 'models/veo-3.1-fast-generate-preview',
      prompt: 'A lighthouse at dusk',
      durationSeconds: 4,
      aspectRatio: '16:9',
      isCancelled: () => Promise.resolve(cancelled),
      onOperation,
      onHoldReserved,
    };
    http.httpGet.mockResolvedValue({ provider: 'GEMINI', apiKey: 'k', baseUrl: null });
    upload.uploadVideoClip.mockResolvedValue('file-1');
    veo.start.mockResolvedValue('op-1');
    veo.poll.mockResolvedValue({ state: 'DONE', downloadUrl: 'https://g/v.mp4' });
    veo.download.mockResolvedValue(Buffer.from('mp4-bytes'));
  });

  describe('a resumed job', () => {
    const resumed = (): ExecuteVideoInput => ({
      ...input,
      resumeOperationId: 'omni-job:v1_abc',
      heldSince: Date.now(),
    });

    it('charges a Stop that lands before the resumed job starts, never leaving the hold', async () => {
      cancelled = true;

      await expect(manager.execute(resumed())).rejects.toBeDefined();
      expect(payg.finalize).toHaveBeenCalledTimes(1);
      expect(payg.release).not.toHaveBeenCalled();
    });

    it('still delivers a bought clip when its job id cannot be saved', async () => {
      onOperation.mockRejectedValueOnce(new Error('db blip'));

      await expect(manager.execute(input)).resolves.toMatchObject({ fileId: 'file-1' });
      expect(payg.release).not.toHaveBeenCalled();
    });

    it('never buys the film again', async () => {
      await manager.execute(resumed());

      expect(veo.start).not.toHaveBeenCalled();
      expect(veo.poll).toHaveBeenCalledWith(expect.anything(), 'omni-job:v1_abc');
      expect(payg.release).not.toHaveBeenCalled();
    });

    it('waits for the other services to come back up', async () => {
      payg.reserve.mockRejectedValueOnce(new Error('auth not up'));
      http.httpGet.mockRejectedValueOnce(new Error('connector not up'));

      await expect(manager.execute(resumed())).resolves.toMatchObject({ fileId: 'file-1' });
      expect(payg.release).not.toHaveBeenCalled();
    });

    it('releases the hold when the key never comes back', async () => {
      http.httpGet.mockRejectedValue(new Error('gone'));

      await expect(manager.execute(resumed())).rejects.toMatchObject({
        code: VideoFailureCode.CONNECTOR_NOT_CONFIGURED,
      });
      expect(payg.release).toHaveBeenCalledTimes(1);
    });

    it('releases the hold when the job can no longer be read', async () => {
      veo.poll.mockResolvedValue({
        state: 'FAILED',
        code: VideoFailureCode.NO_VIDEO_RETURNED,
        detail: 'gone',
      });

      await expect(manager.execute(resumed())).rejects.toMatchObject({
        code: VideoFailureCode.NO_VIDEO_RETURNED,
      });
      expect(payg.release).toHaveBeenCalledTimes(1);
      expect(payg.finalize).not.toHaveBeenCalled();
    });
  });

  it('sends the Service token header on the connector config request', async () => {
    await manager.execute(input);

    const call = http.httpGet.mock.calls.find((c) =>
      String(c[0]).includes('/internal/connectors/config'),
    );
    expect(call?.[1]).toMatchObject({ headers: { Authorization: 'Service tok' } });
  });

  it('reserves a hold sized on the SECONDS, priced by the bare model id', async () => {
    await manager.execute(input);

    expect(payg.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        provider: 'GEMINI',
        model: 'veo-3.1-fast-generate-preview',
        surface: 'VIDEO',
        promptTokens: 0,
        videoSeconds: 4,
      }),
    );
    expect(onHoldReserved).toHaveBeenCalledWith('res-1');
  });

  it('stores the clip and hands back a settlement on the measured seconds, never tokens', async () => {
    const result = await manager.execute(input);

    expect(result).toMatchObject({ fileId: 'file-1', mimeType: 'video/mp4', durationSeconds: 4 });
    expect(result.settlement.calls).toEqual({ toolCalls: 0, videoSeconds: 4 });
    expect(result.settlement.usage).toEqual({
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
    // Finalizing is the caller's job, after the asset row is written.
    expect(payg.finalize).not.toHaveBeenCalled();
    expect(payg.release).not.toHaveBeenCalled();
    const [clip, target] = upload.uploadVideoClip.mock.calls[0] ?? [];
    expect(clip).toMatchObject({ sizeBytes: Buffer.from('mp4-bytes').length });
    expect(target).toMatchObject({ userId: 'user-1', mimeType: 'video/mp4' });
  });

  it('streams an Omni clip from its file, never downloads it, and removes the file', async () => {
    const operationId = OmniClipStore.put(Buffer.alloc(2_048, 7));
    veo.poll.mockResolvedValue({ state: 'DONE', downloadUrl: operationId });
    let path = '';
    upload.uploadVideoClip.mockImplementation(
      async (clip: { open: () => ReadStream; sizeBytes: number }) => {
        const stream = clip.open();
        path = String(stream.path);
        let received = 0;
        for await (const chunk of stream) {
          received += (chunk as Buffer).length;
        }
        expect(received).toBe(clip.sizeBytes);
        return 'file-omni';
      },
    );

    const result = await manager.execute(input);

    expect(result).toMatchObject({ fileId: 'file-omni', sizeBytes: 2_048 });
    expect(veo.download).not.toHaveBeenCalled();
    expect(OmniClipStore.has(operationId)).toBe(false);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the store's own temp file
    expect(existsSync(path)).toBe(false);
  });

  it('removes the Omni file when the store fails, and releases the hold', async () => {
    const operationId = OmniClipStore.put(Buffer.alloc(64, 1));
    veo.poll.mockResolvedValue({ state: 'DONE', downloadUrl: operationId });
    const files: string[] = [];
    upload.uploadVideoClip.mockImplementation((clip: { open: () => ReadStream }) => {
      const stream = clip.open();
      files.push(String(stream.path));
      return Promise.reject(new Error('file down'));
    });

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.STORAGE_FAILED,
    });

    expect(files).toHaveLength(1);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the store's own temp file
    expect(existsSync(files[0] ?? '')).toBe(false);
    expect(payg.release).toHaveBeenCalledWith(expect.anything(), 'CANCELLED');
  });

  it('ends with NO_VIDEO_RETURNED when the Omni clip is no longer held', async () => {
    veo.poll.mockResolvedValue({ state: 'DONE', downloadUrl: 'omni:gone' });

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.NO_VIDEO_RETURNED,
    });
    expect(upload.uploadVideoClip).not.toHaveBeenCalled();
    expect(payg.release).toHaveBeenCalledWith(expect.anything(), 'PROVIDER_ERROR');
  });

  it('never bills more seconds than were held', async () => {
    veo.poll.mockResolvedValue({ state: 'DONE', downloadUrl: 'u', durationSeconds: 9 });

    const result = await manager.execute(input);

    expect(result.settlement.calls.videoSeconds).toBe(4);
  });

  it('polls until done', async () => {
    veo.poll.mockResolvedValueOnce({ state: 'PENDING' });
    veo.poll.mockResolvedValueOnce({ state: 'PENDING' });

    await manager.execute(input);

    expect(veo.poll).toHaveBeenCalledTimes(3);
    expect(onOperation).toHaveBeenCalledWith('op-1');
  });

  it('releases the hold and reports the reason when the provider fails the job', async () => {
    veo.poll.mockResolvedValue({
      state: 'FAILED',
      code: VideoFailureCode.CONTENT_REJECTED,
      detail: 'blocked',
    });

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.CONTENT_REJECTED,
    });
    expect(payg.release).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: 'res-1' }),
      'PROVIDER_ERROR',
    );
    expect(payg.finalize).not.toHaveBeenCalled();
  });

  it('releases the hold when the provider refuses to start', async () => {
    veo.start.mockRejectedValue(new Error('boom'));

    await expect(manager.execute(input)).rejects.toThrow('boom');
    expect(payg.release).toHaveBeenCalledTimes(1);
  });

  it('finalizes the hold on the asked seconds, never releases it, when the user stops after the vendor has the job', async () => {
    veo.poll.mockImplementation(() => {
      cancelled = true;
      return Promise.resolve({ state: 'PENDING' });
    });

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: 'VIDEO_GENERATION_CANCELLED',
    });
    expect(payg.finalize).toHaveBeenCalledWith(HOLD, expect.anything(), {
      toolCalls: 0,
      videoSeconds: 4,
    });
    expect(payg.release).not.toHaveBeenCalled();
    expect(upload.uploadVideoClip).not.toHaveBeenCalled();
  });

  it('releases the hold, charges nothing, when the user stops before the vendor has the job', async () => {
    const answers = [false, true];
    input.isCancelled = () => Promise.resolve(answers.shift() ?? true);

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: 'VIDEO_GENERATION_CANCELLED',
    });
    expect(veo.start).not.toHaveBeenCalled();
    expect(payg.release).toHaveBeenCalledWith(HOLD, 'CANCELLED');
    expect(payg.finalize).not.toHaveBeenCalled();
  });

  it('still ends as a Stop when the finalize of a stopped job fails', async () => {
    payg.finalize.mockRejectedValue(new Error('auth down'));
    veo.poll.mockImplementation(() => {
      cancelled = true;
      return Promise.resolve({ state: 'PENDING' });
    });

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: 'VIDEO_GENERATION_CANCELLED',
    });
    expect(payg.release).not.toHaveBeenCalled();
  });

  it('prices the hold and the result on the sized row of the output height', async () => {
    const result = await manager.execute({
      ...input,
      model: 'gemini-omni-1.2-flash',
      heightPixels: 1_080,
    });

    expect(payg.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-omni-1.2-flash@1080p' }),
    );
    expect(result.priceKey).toBe('gemini-omni-1.2-flash@1080p');
  });

  it('makes and prices a retired Omni 1.1 name as Omni 1.2: the model asked is the row metered', async () => {
    const result = await manager.execute({
      ...input,
      model: 'gemini-omni-1.1-flash',
      heightPixels: 720,
    });

    expect(veo.start).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ model: 'gemini-omni-1.2-flash' }),
    );
    expect(payg.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-omni-1.2-flash@720p' }),
    );
    expect(result.priceKey).toBe('gemini-omni-1.2-flash@720p');
  });

  it('stops waiting for the vendor before the credit sweeper could reclaim the hold', async () => {
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    onHoldReserved.mockImplementation(() => {
      now += 16 * 60_000;
      return Promise.resolve();
    });
    veo.poll.mockResolvedValue({ state: 'PENDING' });

    try {
      await expect(manager.execute(input)).rejects.toMatchObject({
        code: VideoFailureCode.GENERATION_TIMED_OUT,
      });
    } finally {
      clock.mockRestore();
      onHoldReserved.mockReset();
    }
    expect(veo.poll).not.toHaveBeenCalled();
    // The vendor has the job: the hold is finalized on the asked seconds, never released.
    expect(payg.finalize).toHaveBeenCalledWith(HOLD, expect.anything(), {
      toolCalls: 0,
      videoSeconds: 4,
    });
    expect(payg.release).not.toHaveBeenCalled();
  });

  it('finalizes a restarted job whose hold age is unknown, instead of waiting past the hold', async () => {
    await expect(manager.execute({ ...input, resumeOperationId: 'op-9' })).rejects.toMatchObject({
      code: VideoFailureCode.GENERATION_TIMED_OUT,
    });

    expect(veo.start).not.toHaveBeenCalled();
    expect(veo.poll).not.toHaveBeenCalled();
    expect(payg.finalize).toHaveBeenCalledWith(HOLD, expect.anything(), {
      toolCalls: 0,
      videoSeconds: 4,
    });
    expect(payg.release).not.toHaveBeenCalled();
  });

  it('finalizes a restarted job whose hold is already older than it can wait', async () => {
    await expect(
      manager.execute({
        ...input,
        resumeOperationId: 'op-9',
        heldSince: Date.now() - 14 * 60_000,
      }),
    ).rejects.toMatchObject({ code: VideoFailureCode.GENERATION_TIMED_OUT });

    expect(veo.poll).not.toHaveBeenCalled();
    expect(payg.finalize).toHaveBeenCalledTimes(1);
    expect(payg.release).not.toHaveBeenCalled();
  });

  it('polls a restarted job whose hold age is known and young, and stores the clip', async () => {
    const result = await manager.execute({
      ...input,
      resumeOperationId: 'op-9',
      heldSince: Date.now() - 60_000,
    });

    expect(veo.start).not.toHaveBeenCalled();
    expect(veo.poll).toHaveBeenCalledWith(expect.anything(), 'op-9');
    expect(result.fileId).toBe('file-1');
    expect(payg.finalize).not.toHaveBeenCalled();
  });

  it('finalizes a hold known only by its id on the asked seconds', async () => {
    await manager.settleAbandoned('res-7', 6);

    expect(payg.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: 'res-7' }),
      expect.anything(),
      { toolCalls: 0, videoSeconds: 6 },
    );
    expect(payg.release).not.toHaveBeenCalled();
  });

  it('refuses before any hold when already cancelled', async () => {
    cancelled = true;

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: 'VIDEO_GENERATION_CANCELLED',
    });
    expect(payg.reserve).not.toHaveBeenCalled();
  });

  it('releases the hold when file-service cannot store the clip', async () => {
    upload.uploadVideoClip.mockRejectedValue(new Error('file down'));

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.STORAGE_FAILED,
    });
    expect(payg.release).toHaveBeenCalledWith(expect.anything(), 'CANCELLED');
    expect(payg.finalize).not.toHaveBeenCalled();
  });

  it('refuses an empty or oversized download and releases the hold', async () => {
    veo.download.mockResolvedValueOnce(Buffer.alloc(0));
    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.NO_VIDEO_RETURNED,
    });

    veo.download.mockResolvedValueOnce(Buffer.alloc(41 * 1024 * 1024));
    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.VIDEO_TOO_LARGE,
    });
    expect(payg.release).toHaveBeenCalledTimes(2);
  });

  it('turns a credit refusal into a 402 without dialling the provider', async () => {
    payg.reserve.mockRejectedValue(
      new PaygCreditExhaustedError(BillingErrorCode.PAYG_CREDIT_EXHAUSTED, 0, 400_000),
    );

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
      status: 402,
    });
    expect(veo.start).not.toHaveBeenCalled();
  });

  it('says the connector is missing when the config lookup fails', async () => {
    http.httpGet.mockRejectedValue(new Error('404'));

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: VideoFailureCode.CONNECTOR_NOT_CONFIGURED,
    });
    expect(payg.reserve).not.toHaveBeenCalled();
  });

  it('refuses a provider it does not know', async () => {
    await expect(manager.execute({ ...input, provider: 'VIDEO_OPENAI' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_VIDEO_PROVIDER',
    });
  });

  it('finalizes on the seconds when the caller settles, and releases on a failed persist', async () => {
    const { settlement } = await manager.execute(input);

    await manager.settle(settlement);
    await manager.releaseUnpersisted(settlement);
    await manager.releaseAbandoned('res-9', 'gen-9');

    expect(payg.finalize).toHaveBeenCalledWith(settlement.hold, settlement.usage, {
      toolCalls: 0,
      videoSeconds: 4,
    });
    expect(payg.release).toHaveBeenCalledWith(settlement.hold, 'CANCELLED');
    expect(payg.release).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: 'res-9' }),
      'CANCELLED',
    );
  });
});
