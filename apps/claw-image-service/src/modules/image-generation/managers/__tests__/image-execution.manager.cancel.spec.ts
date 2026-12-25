import { type Mock, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { PaygMeter } from '@claw/shared-entitlements';

import { buildInterServiceAuthHeader, httpDelete, httpGet, httpPost } from '@common/utilities';

import { ImageProviderCancel } from '../../../../common/enums';
import {
  IMAGE_PROVIDER_GEMINI,
  IMAGE_PROVIDER_LOCAL,
  IMAGE_PROVIDER_LOCAL_COMFYUI,
  IMAGE_PROVIDER_OPENAI,
} from '../../../../common/constants';
import { generateWithGemini } from '../../adapters/gemini-image.adapter';
import {
  IMAGE_GENERATION_CANCELLED_CODE,
  IMAGE_ORPHAN_DELETE_TIMEOUT_MS,
} from '../../constants/image-cancel.constants';
import { isImageCancelledError } from '../../utilities/image-cancel.utility';
import { ImageExecutionManager } from '../image-execution.manager';
import { mediaSettingsStub } from '../../__tests__/fixtures/media-settings.fixture';
import type { ComfyUIProgressAdapter } from '../../../runtime-progress/adapters/comfyui-progress.adapter';
import type { StableDiffusionWebuiProgressAdapter } from '../../../runtime-progress/adapters/stable-diffusion-webui-progress.adapter';
import type { ExecuteImageInput, ImageSettlement } from '../../types/image-generation.types';

vi.mock('@common/utilities');
vi.mock('../../adapters/gemini-image.adapter');

const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: appConfigGet },
}));

const httpGetMock = vi.mocked(httpGet);
const httpPostMock = vi.mocked(httpPost);
const httpDeleteMock = vi.mocked(httpDelete);
const geminiMock = vi.mocked(generateWithGemini);

type Harness = {
  manager: ImageExecutionManager;
  reserve: Mock;
  finalize: Mock;
  release: Mock;
  comfyCancel: Mock;
  streamGenerate: Mock;
  sdCancel: Mock;
};

const harness = (): Harness => {
  const reserve = vi.fn().mockResolvedValue({
    metered: true,
    reservationId: 'res-cancel-1',
    maxOutputTokens: 8192,
    clamped: false,
    heldMicroUsd: 41_000,
    availableAfterMicroUsd: 959_000,
    reason: null,
  });
  const finalize = vi.fn().mockResolvedValue(undefined);
  const release = vi.fn().mockResolvedValue(undefined);
  const comfyCancel = vi.fn().mockResolvedValue(true);
  const streamGenerate = vi.fn();
  const sdCancel = vi.fn().mockResolvedValue(undefined);
  const payg: Pick<PaygMeter, 'reserve' | 'finalize' | 'release'> = { reserve, finalize, release };
  const comfy: Pick<ComfyUIProgressAdapter, 'cancel' | 'streamGenerate'> = {
    cancel: comfyCancel,
    streamGenerate,
  };
  const sd: Pick<StableDiffusionWebuiProgressAdapter, 'cancel'> = { cancel: sdCancel };
  const manager = new ImageExecutionManager(
    comfy as ComfyUIProgressAdapter,
    payg as PaygMeter,
    sd as StableDiffusionWebuiProgressAdapter,
    mediaSettingsStub(),
    { assertTrialLive: vi.fn() } as never,
  );
  return { manager, reserve, finalize, release, comfyCancel, streamGenerate, sdCancel };
};

const input = (isCancelled: () => Promise<boolean>): ExecuteImageInput => ({
  prompt: 'a cute tabby cat',
  provider: IMAGE_PROVIDER_GEMINI,
  model: 'gemini-2.5-flash-image',
  userId: 'user-1',
  requestId: 'gen-1:attempt-a',
  isCancelled,
});

const caught = async (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error,
  );

describe('ImageExecutionManager — user cancellation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file-service:4005',
      CONNECTOR_SERVICE_URL: 'http://connector-service:4004',
      STABLE_DIFFUSION_URL: 'http://stable-diffusion:7860',
      COMFYUI_BASE_URL: 'http://comfyui:8188',
    });
    vi.mocked(buildInterServiceAuthHeader).mockReturnValue('Service image-token');
    httpGetMock.mockResolvedValue({ provider: 'GEMINI', apiKey: 'k', baseUrl: undefined });
    httpPostMock.mockResolvedValue({ fileId: 'file-1' });
    geminiMock.mockResolvedValue({ imageBase64: 'AAA', mimeType: 'image/png' });
  });

  it('cancelled before the call: no hold, no provider call, no stored file', async () => {
    const h = harness();

    const error = await caught(h.manager.execute(input(async () => Promise.resolve(true))));

    expect(isImageCancelledError(error)).toBe(true);
    expect(h.reserve).not.toHaveBeenCalled();
    expect(geminiMock).not.toHaveBeenCalled();
    expect(httpPostMock).not.toHaveBeenCalled();
    expect(h.release).not.toHaveBeenCalled();
  });

  it('cancelled while the provider worked: result dropped before storing, hold FINALIZED on its units (the vendor billed it), never released', async () => {
    const h = harness();
    const probe = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const error = await caught(h.manager.execute(input(probe)));

    expect(error).toMatchObject({ code: IMAGE_GENERATION_CANCELLED_CODE });
    expect(geminiMock).toHaveBeenCalledTimes(1);
    expect(httpPostMock).not.toHaveBeenCalled();
    expect(h.finalize).toHaveBeenCalledTimes(1);
    expect(h.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ reservationId: 'res-cancel-1' }),
      expect.anything(),
      expect.anything(),
    );
    expect(h.release).not.toHaveBeenCalled();
  });

  it('hands a metered hold id to onHoldReserved so the row can carry it', async () => {
    const h = harness();
    const onHoldReserved = vi.fn().mockResolvedValue(undefined);

    await h.manager.execute({ ...input(async () => Promise.resolve(false)), onHoldReserved });

    expect(onHoldReserved).toHaveBeenCalledWith('res-cancel-1');
  });

  it('a failing onHoldReserved never fails the attempt', async () => {
    const h = harness();
    const onHoldReserved = vi.fn().mockRejectedValue(new Error('db down'));

    const result = await h.manager.execute({
      ...input(async () => Promise.resolve(false)),
      onHoldReserved,
    });

    expect(result.settlement?.hold.reservationId).toBe('res-cancel-1');
    expect(h.release).not.toHaveBeenCalled();
  });

  it('releaseAbandoned gives the hold back as TIMEOUT, never finalizes', async () => {
    const h = harness();

    await h.manager.releaseAbandoned('res-dead-1', 'gen-dead');

    expect(h.release).toHaveBeenCalledWith(
      expect.objectContaining({ metered: true, reservationId: 'res-dead-1' }),
      'TIMEOUT',
    );
    expect(h.finalize).not.toHaveBeenCalled();
  });

  it('not cancelled: stores the image and leaves the hold open for the caller to settle', async () => {
    const h = harness();

    const result = await h.manager.execute(input(async () => Promise.resolve(false)));

    expect(result.fileId).toBe('file-1');
    expect(result.settlement).toBeDefined();
    expect(h.release).not.toHaveBeenCalled();
  });

  it('settleCancelledAfterVendor reports false and calls nothing for a local attempt (no hold)', async () => {
    const h = harness();
    expect(await h.manager.settleCancelledAfterVendor(undefined)).toBe(false);
    expect(h.release).not.toHaveBeenCalled();
    expect(h.finalize).not.toHaveBeenCalled();
  });

  it('a cancel after the vendor answered FINALIZES the paid hold on its measured units and never releases it', async () => {
    const h = harness();
    const settlement: ImageSettlement = {
      hold: {
        metered: true,
        reservationId: 'res-cancel-2',
        maxOutputTokens: 8192,
        clamped: false,
        heldMicroUsd: 41_000,
        availableAfterMicroUsd: 959_000,
        reason: null,
      },
      usage: { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
      calls: { imageUnits: 1 },
    };
    expect(await h.manager.settleCancelledAfterVendor(settlement)).toBe(true);
    expect(h.finalize).toHaveBeenCalledWith(settlement.hold, settlement.usage, settlement.calls);
    expect(h.release).not.toHaveBeenCalled();
  });

  // ADR-120 addendum 3: bytes stored, then the cancel won — the file is removed
  // through file-service's owner-checked internal DELETE, best-effort.
  describe('discardStoredImage — orphan cleanup after a cancel wins', () => {
    it('deletes the stored file once via the service-token internal route, owner-scoped and bounded', async () => {
      const h = harness();
      httpDeleteMock.mockResolvedValue(undefined);

      await h.manager.discardStoredImage('file-9', 'user-1', 'gen-9');

      expect(httpDeleteMock).toHaveBeenCalledTimes(1);
      const [url, config] = httpDeleteMock.mock.calls[0] ?? [];
      expect(url).toBe('http://file-service:4005/api/v1/internal/files/file-9');
      expect(config).toMatchObject({
        params: { userId: 'user-1' },
        headers: { Authorization: 'Service image-token' },
        timeout: IMAGE_ORPHAN_DELETE_TIMEOUT_MS,
      });
      // Already gone counts as deleted; a server error does not.
      expect(config?.validateStatus?.(204)).toBe(true);
      expect(config?.validateStatus?.(404)).toBe(true);
      expect(config?.validateStatus?.(500)).toBe(false);
      expect(h.release).not.toHaveBeenCalled();
      expect(h.finalize).not.toHaveBeenCalled();
    });

    it('logs and swallows a delete failure (never throws into the cancel flow)', async () => {
      const h = harness();
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {
        // silenced: the assertion below reads the call
      });
      httpDeleteMock.mockRejectedValue(new Error('timeout of 10000ms exceeded'));

      await expect(
        h.manager.discardStoredImage('file-9', 'user-1', 'gen-9'),
      ).resolves.toBeUndefined();

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          'imageOrphanCleanup generationId=gen-9 fileId=file-9 outcome=FAILED',
        ),
      );
      warn.mockRestore();
    });
  });

  describe("requestProviderCancel — never stops another user's job", () => {
    const comfyResult = {
      promptId: 'prompt-42',
      imageBase64: 'AAA',
      mimeType: 'image/png',
      filename: 'out.png',
      subfolder: '',
      nodeTimings: [],
    };

    /** Runs a ComfyUI attempt that stays in flight until `finish` is called. */
    const comfyInFlight = (h: Harness, generationId: string): { finish: () => Promise<void> } => {
      let release: () => void = () => {
        // replaced synchronously by the Promise executor below
      };
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      h.streamGenerate.mockImplementationOnce(
        async (options: { onPromptAccepted?: (promptId: string) => void }) => {
          options.onPromptAccepted?.('prompt-42');
          await gate;
          return comfyResult;
        },
      );
      const run = h.manager.execute({
        prompt: 'a cat',
        provider: IMAGE_PROVIDER_LOCAL_COMFYUI,
        model: 'sd15.safetensors',
        userId: 'user-1',
        requestId: `${generationId}:attempt`,
        generationId,
      });
      return {
        finish: async () => {
          release();
          await run;
        },
      };
    };

    it('ComfyUI with a known prompt id: TARGETED interrupt carrying that prompt_id', async () => {
      const h = harness();
      const job = comfyInFlight(h, 'gen-comfy');
      // The plan is checked before our own server is called, so the run is a few ticks further on.
      await new Promise((resolve) => setImmediate(resolve));

      expect(await h.manager.requestProviderCancel('gen-comfy', IMAGE_PROVIDER_LOCAL_COMFYUI)).toBe(
        ImageProviderCancel.REQUESTED,
      );
      expect(h.comfyCancel).toHaveBeenCalledWith('http://comfyui:8188', 'prompt-42');
      await job.finish();
    });

    it('ComfyUI with an unknown prompt id (other replica / other generation): no interrupt at all', async () => {
      const h = harness();
      const job = comfyInFlight(h, 'gen-other');
      await Promise.resolve();

      expect(await h.manager.requestProviderCancel('gen-comfy', IMAGE_PROVIDER_LOCAL_COMFYUI)).toBe(
        ImageProviderCancel.UNSUPPORTED,
      );
      expect(h.comfyCancel).not.toHaveBeenCalled();
      await job.finish();
    });

    it('ComfyUI after the run settled: the prompt id is forgotten, so no interrupt', async () => {
      const h = harness();
      const job = comfyInFlight(h, 'gen-comfy');
      await job.finish();

      expect(await h.manager.requestProviderCancel('gen-comfy', IMAGE_PROVIDER_LOCAL_COMFYUI)).toBe(
        ImageProviderCancel.UNSUPPORTED,
      );
      expect(h.comfyCancel).not.toHaveBeenCalled();
    });

    it('SD WebUI: never interrupted — its interrupt has no job target and nothing proves ours is running', async () => {
      const h = harness();
      expect(await h.manager.requestProviderCancel('gen-sd', IMAGE_PROVIDER_LOCAL)).toBe(
        ImageProviderCancel.UNSUPPORTED,
      );
      expect(h.sdCancel).not.toHaveBeenCalled();
      expect(h.comfyCancel).not.toHaveBeenCalled();
    });

    it('cloud provider: reports unsupported and touches no runtime', async () => {
      const h = harness();
      expect(await h.manager.requestProviderCancel('gen-cloud', IMAGE_PROVIDER_OPENAI)).toBe(
        ImageProviderCancel.UNSUPPORTED,
      );
      expect(h.sdCancel).not.toHaveBeenCalled();
      expect(h.comfyCancel).not.toHaveBeenCalled();
    });
  });
});
