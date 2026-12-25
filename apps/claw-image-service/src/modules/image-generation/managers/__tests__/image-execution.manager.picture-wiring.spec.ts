import { type Mock, vi } from 'vitest';

import { buildInterServiceAuthHeader, httpGet, httpPost } from '@common/utilities';

import { BusinessException } from '../../../../common/errors';
import { MEDIA_SETTING_KEYS } from '../../../tunable-settings/constants/media-setting-keys.constants';
import { generateWithGemini } from '../../adapters/gemini-image.adapter';
import { generateWithOpenAI } from '../../adapters/openai-image.adapter';
import { editWithXai, generateWithXai } from '../../adapters/xai-image.adapter';
import { IMAGE_PAYG_NOMINAL_OUTPUT_TOKENS } from '../../constants/image-payg.constants';
import { ImageExecutionManager } from '../image-execution.manager';
import { mediaSettingsStub } from '../../__tests__/fixtures/media-settings.fixture';
import type { ExecuteImageInput } from '../../types/image-generation.types';

vi.mock('@common/utilities');
vi.mock('../../adapters/openai-image.adapter');
vi.mock('../../adapters/openai-image-edit.adapter');
vi.mock('../../adapters/gemini-image.adapter');
vi.mock('../../adapters/xai-image.adapter');
vi.mock('../../adapters/stable-diffusion.adapter');

const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

type MeterMock = { reserve: Mock; finalize: Mock; release: Mock };

const meter = (): MeterMock => ({
  reserve: vi.fn().mockResolvedValue({
    metered: true,
    reservationId: 'res-pic-1',
    maxOutputTokens: IMAGE_PAYG_NOMINAL_OUTPUT_TOKENS,
    clamped: false,
    heldMicroUsd: 50_000,
    availableAfterMicroUsd: 950_000,
    reason: null,
  }),
  finalize: vi.fn().mockResolvedValue(undefined),
  release: vi.fn().mockResolvedValue(undefined),
});

const build = (
  payg: MeterMock,
  settings: Readonly<Record<string, number>> = {},
): ImageExecutionManager =>
  new ImageExecutionManager(
    { streamGenerate: vi.fn() } as never,
    payg as never,
    {} as never,
    mediaSettingsStub(settings),
    { assertTrialLive: vi.fn() } as never,
  );

const input = (overrides: Partial<ExecuteImageInput> = {}): ExecuteImageInput => ({
  prompt: 'a lighthouse at dusk',
  provider: 'IMAGE_GEMINI',
  model: 'gemini-nano-banana-2.1',
  userId: 'user-1',
  requestId: 'gen-1:attempt-a',
  ...overrides,
});

const REF = { base64: 'c3Jj', mimeType: 'image/png' };

// What the picture options of a request become on the wire, and what each call is metered on.
describe('ImageExecutionManager: picture size, quality, references and edits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file-service:4005',
      CONNECTOR_SERVICE_URL: 'http://connector-service:4004',
      INTER_SERVICE_AUTH_TOKEN: 'image-service-secret-token-aaaaaaaa',
    });
    vi.mocked(buildInterServiceAuthHeader).mockReturnValue('Service image-token');
    vi.mocked(httpGet).mockResolvedValue({ provider: 'X', apiKey: 'k', baseUrl: undefined });
    vi.mocked(httpPost).mockResolvedValue({ fileId: 'file-1' });
    vi.mocked(generateWithGemini).mockResolvedValue({ imageBase64: 'AAA', mimeType: 'image/png' });
    vi.mocked(generateWithXai).mockResolvedValue({ imageBase64: 'AAA', mimeType: 'image/jpeg' });
    vi.mocked(editWithXai).mockResolvedValue({ imageBase64: 'AAA', mimeType: 'image/jpeg' });
    vi.mocked(generateWithOpenAI).mockResolvedValue({ imageBase64: 'AAA', mimeType: 'image/png' });
  });

  describe('Gemini', () => {
    it('sends the asked size as it is, inside the admin maximum side', async () => {
      await build(meter()).execute(input({ width: 1920, height: 1080 }));
      expect(vi.mocked(generateWithGemini).mock.calls[0]?.[6]).toMatchObject({
        width: 1920,
        height: 1080,
      });
    });

    it('brings a size above the admin maximum side down, keeping its shape', async () => {
      await build(meter(), { [MEDIA_SETTING_KEYS.imageMaxSide]: 1024 }).execute(
        input({ width: 4096, height: 2304 }),
      );
      expect(vi.mocked(generateWithGemini).mock.calls[0]?.[6]).toMatchObject({
        width: 1024,
        height: 576,
      });
    });

    it('leaves an unset size unset, so a reference edit keeps the reference shape', async () => {
      await build(meter()).execute(input({ referenceImageBase64: REF.base64 }));
      const options = vi.mocked(generateWithGemini).mock.calls[0]?.[6];
      expect(options?.width).toBeUndefined();
      expect(options?.height).toBeUndefined();
    });

    it('sends every attached picture in order and asks for the edit wording', async () => {
      await build(meter()).execute(
        input({
          referenceImageBase64: 'cDE=',
          referenceImageMimeType: 'image/jpeg',
          additionalReferences: [REF, { base64: 'cDM=' }],
        }),
      );
      const options = vi.mocked(generateWithGemini).mock.calls[0]?.[6];
      expect(options?.intent).toBe('edit');
      expect(options?.references).toEqual([
        { base64: 'cDE=', mimeType: 'image/jpeg' },
        REF,
        // A picture with no stated type is sent as the type its bytes show, else PNG.
        { base64: 'cDM=', mimeType: 'image/png' },
      ]);
    });

    it('sends no intent for a plain picture', async () => {
      await build(meter()).execute(input());
      expect(vi.mocked(generateWithGemini).mock.calls[0]?.[6]?.intent).toBeUndefined();
    });

    it('refuses more pictures than media.image.referenceMax before any hold or call', async () => {
      const payg = meter();
      const error: unknown = await build(payg, { [MEDIA_SETTING_KEYS.imageReferenceMax]: 2 })
        .execute(
          input({
            referenceImageBase64: REF.base64,
            referenceImageMimeType: REF.mimeType,
            additionalReferences: [REF, REF],
          }),
        )
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(BusinessException);
      expect((error as BusinessException).code).toBe('IMAGE_TOO_MANY_REFERENCES');
      expect(payg.reserve).not.toHaveBeenCalled();
      expect(generateWithGemini).not.toHaveBeenCalled();
    });

    it('refuses 15 pictures even when the admin setting allows them: Gemini takes 14', async () => {
      const payg = meter();
      await expect(
        build(payg, { [MEDIA_SETTING_KEYS.imageReferenceMax]: 99 }).execute(
          input({
            referenceImageBase64: REF.base64,
            additionalReferences: Array.from({ length: 14 }, () => REF),
          }),
        ),
      ).rejects.toMatchObject({ code: 'IMAGE_TOO_MANY_REFERENCES' });
      expect(payg.reserve).not.toHaveBeenCalled();
    });

    it('meters the Gemini default model on its own row', async () => {
      const payg = meter();
      await build(payg).execute(input({ width: 2048, height: 2048 }));
      expect(payg.reserve).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'GEMINI', model: 'gemini-nano-banana-2.1' }),
      );
    });
  });

  describe('xAI Grok', () => {
    const grok = (overrides: Partial<ExecuteImageInput> = {}): ExecuteImageInput =>
      input({ provider: 'IMAGE_GROK', model: 'grok-imagine-image-2.0', ...overrides });

    it('never asks for 2k: a bigger picture is brought down to 1k, because only 1k is priced', async () => {
      await build(meter()).execute(grok({ width: 2048, height: 1152 }));
      const options = vi.mocked(generateWithXai).mock.calls[0]?.[4];
      expect(options).toMatchObject({ width: 1024, height: 576 });
    });

    it('passes the low quality word on, and only that one reaches the adapter as quality', async () => {
      await build(meter()).execute(grok({ quality: 'low' }));
      expect(vi.mocked(generateWithXai).mock.calls[0]?.[4]).toMatchObject({ quality: 'low' });
    });

    it('meters a Grok picture on its own per-image row, whatever size was asked', async () => {
      const payg = meter();
      await build(payg).execute(grok({ width: 2048, height: 2048 }));
      expect(payg.reserve).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'GROK', model: 'grok-imagine-image-2.0' }),
      );
    });

    it('edits through /images/edits on the plain model, one picture, metered on the dearest Grok row', async () => {
      const payg = meter();
      await build(payg).execute(
        grok({
          prompt: 'make the sky violet',
          referenceImageBase64: REF.base64,
          referenceImageMimeType: REF.mimeType,
          width: 1024,
          height: 768,
        }),
      );
      expect(generateWithXai).not.toHaveBeenCalled();
      expect(editWithXai).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'grok-imagine-image',
          prompt: 'make the sky violet',
          references: [REF],
          width: 1024,
          height: 768,
        }),
      );
      expect(payg.reserve).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'GROK', model: 'grok-imagine-image-2.0' }),
      );
    });

    it('refuses a second picture for a Grok edit before any hold: the adapter sends one', async () => {
      const payg = meter();
      await expect(
        build(payg).execute(
          grok({
            referenceImageBase64: REF.base64,
            referenceImageMimeType: REF.mimeType,
            additionalReferences: [REF],
          }),
        ),
      ).rejects.toMatchObject({ code: 'IMAGE_TOO_MANY_REFERENCES' });
      expect(payg.reserve).not.toHaveBeenCalled();
      expect(editWithXai).not.toHaveBeenCalled();
    });
  });

  describe('OpenAI gpt-image 2.6', () => {
    const openai = (overrides: Partial<ExecuteImageInput> = {}): ExecuteImageInput =>
      input({ provider: 'IMAGE_OPENAI', model: 'gpt-image-2.6-flare', ...overrides });

    it('snaps the size to one the price row was written for and meters the bare (high) row', async () => {
      const payg = meter();
      await build(payg).execute(openai({ width: 1920, height: 1080 }));
      const call = vi.mocked(generateWithOpenAI).mock.calls[0];
      expect(call?.[4]).toBe(1536);
      expect(call?.[5]).toBe(1024);
      expect(call?.[6]).toBe('high');
      expect(payg.reserve).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'OPENAI', model: 'gpt-image-2.6-flare' }),
      );
    });

    it('sends low and meters the low row when low quality was asked', async () => {
      const payg = meter();
      await build(payg).execute(openai({ quality: 'low' }));
      expect(vi.mocked(generateWithOpenAI).mock.calls[0]?.[6]).toBe('low');
      expect(payg.reserve).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-image-2.6-flare@low' }),
      );
    });

    it('turns a medium or hd request into high: no price exists between low and high', async () => {
      const payg = meter();
      await build(payg).execute(openai({ quality: 'medium' }));
      expect(vi.mocked(generateWithOpenAI).mock.calls[0]?.[6]).toBe('high');
      expect(payg.reserve).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-image-2.6-flare' }),
      );
    });

    it('refuses two pictures: the OpenAI edit adapter carries one', async () => {
      const payg = meter();
      await expect(
        build(payg).execute(
          openai({
            referenceImageBase64: REF.base64,
            referenceImageMimeType: REF.mimeType,
            additionalReferences: [REF],
          }),
        ),
      ).rejects.toMatchObject({ code: 'IMAGE_TOO_MANY_REFERENCES' });
      expect(payg.reserve).not.toHaveBeenCalled();
    });
  });
});
