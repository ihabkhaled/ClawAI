import { PaygCreditExhaustedError } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';
import { vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { AudioFailureCode } from '../../../../common/enums';
import { AudioKind } from '../../../../generated/prisma';
import { AudioSettingsService } from '../../services/audio-settings.service';
import type { ExecuteAudioInput } from '../../types/audio-generation.types';
import { audioFailure } from '../../utilities/audio-provider-error.utility';
import { AudioExecutionManager } from '../audio-execution.manager';

const http = vi.hoisted(() => ({
  httpGet: vi.fn(),
  httpPost: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service tok',
}));
const lyria = vi.hoisted(() => ({ synthesize: vi.fn() }));

vi.mock('@common/utilities', () => http);
vi.mock('../../constants/audio-provider-clients.constants', () => ({
  AUDIO_CLIENTS: new Map([['MUSIC:AUDIO_GEMINI', lyria]]),
}));

const HOLD = {
  metered: true,
  reservationId: 'res-1',
  heldMicroUsd: 100_000,
  maxOutputTokens: 1,
  clamped: false,
  availableAfterMicroUsd: 0,
  reason: null,
};
const song = {
  bytes: Buffer.from('mp3'),
  mimeType: 'audio/mpeg',
  durationSeconds: null,
  usage: null,
};

describe('AudioExecutionManager music backup', () => {
  let payg: {
    reserve: ReturnType<typeof vi.fn>;
    finalize: ReturnType<typeof vi.fn>;
    release: ReturnType<typeof vi.fn>;
  };
  let manager: AudioExecutionManager;
  let input: ExecuteAudioInput;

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
    manager = new AudioExecutionManager(payg as never, new AudioSettingsService());
    input = {
      generationId: 'gen-1',
      requestId: 'audio:gen-1',
      userId: 'user-1',
      kind: AudioKind.MUSIC,
      provider: 'AUDIO_GEMINI',
      model: 'lyria-4',
      prompt: 'a calm tune',
      voice: '',
      format: 'mp3',
      style: 'lofi',
      instrumental: true,
      isCancelled: () => Promise.resolve(false),
      onHoldReserved: vi.fn(),
    };
    http.httpGet.mockResolvedValue({ provider: 'GEMINI', apiKey: 'k', baseUrl: null });
    http.httpPost.mockResolvedValue({ fileId: 'file-1' });
    lyria.synthesize.mockResolvedValue(song);
  });

  it('makes the song on Lyria 4 with its style, one hold and one settlement', async () => {
    const result = await manager.execute(input);

    expect(lyria.synthesize).toHaveBeenCalledTimes(1);
    expect(lyria.synthesize.mock.calls[0]?.[1]).toMatchObject({
      model: 'lyria-4',
      style: 'lofi',
      instrumental: true,
      timeoutMs: 300_000,
    });
    expect(payg.reserve).toHaveBeenCalledTimes(1);
    expect(payg.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'GEMINI', model: 'lyria-4', imageUnits: 1 }),
    );
    expect(result.answered).toEqual({ provider: 'AUDIO_GEMINI', model: 'lyria-4', voice: null });
  });

  it.each([
    AudioFailureCode.PROVIDER_UNAVAILABLE,
    AudioFailureCode.MODEL_UNAVAILABLE,
    AudioFailureCode.PROVIDER_QUOTA_EXCEEDED,
    AudioFailureCode.GENERATION_TIMED_OUT,
  ])('tries Lyria 3.5 under its own hold after %s, and releases the first hold', async (code) => {
    lyria.synthesize.mockRejectedValueOnce(audioFailure(code));

    const result = await manager.execute(input);

    expect(lyria.synthesize).toHaveBeenCalledTimes(2);
    expect(lyria.synthesize.mock.calls[1]?.[1]).toMatchObject({ model: 'lyria-3.5' });
    expect(payg.reserve).toHaveBeenCalledTimes(2);
    expect(payg.reserve.mock.calls[0]?.[0]).toMatchObject({
      model: 'lyria-4',
      requestId: 'audio:gen-1',
    });
    expect(payg.reserve.mock.calls[1]?.[0]).toMatchObject({
      model: 'lyria-3.5',
      requestId: 'audio:gen-1:lyria-3.5',
    });
    expect(payg.release).toHaveBeenCalledTimes(1);
    expect(payg.finalize).not.toHaveBeenCalled();
    expect(result.answered.model).toBe('lyria-3.5');
  });

  it('goes to the backup when Lyria 4 has no price row, never serving it free', async () => {
    payg.reserve
      .mockRejectedValueOnce(
        new PaygCreditExhaustedError(BillingErrorCode.PAYG_MODEL_UNPRICED, 0, null),
      )
      .mockResolvedValue(HOLD);

    const result = await manager.execute(input);

    expect(lyria.synthesize).toHaveBeenCalledTimes(1);
    expect(result.answered.model).toBe('lyria-3.5');
  });

  it('never moves a refused brief to the backup', async () => {
    lyria.synthesize.mockRejectedValue(audioFailure(AudioFailureCode.CONTENT_REJECTED));

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: AudioFailureCode.CONTENT_REJECTED,
    });
    expect(lyria.synthesize).toHaveBeenCalledTimes(1);
    expect(payg.release).toHaveBeenCalledTimes(1);
  });

  it('never moves a credit refusal to the backup', async () => {
    payg.reserve.mockRejectedValue(
      new PaygCreditExhaustedError(BillingErrorCode.PAYG_CREDIT_EXHAUSTED, 0, 5),
    );

    await expect(manager.execute(input)).rejects.toMatchObject({ status: 402 });
    expect(payg.reserve).toHaveBeenCalledTimes(1);
    expect(lyria.synthesize).not.toHaveBeenCalled();
  });

  it('releases both holds and fails when the backup fails too', async () => {
    lyria.synthesize.mockRejectedValue(audioFailure(AudioFailureCode.PROVIDER_UNAVAILABLE));

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: AudioFailureCode.PROVIDER_UNAVAILABLE,
    });
    expect(payg.reserve).toHaveBeenCalledTimes(2);
    expect(payg.release).toHaveBeenCalledTimes(2);
    expect(payg.finalize).not.toHaveBeenCalled();
  });

  it('keeps a model the user named alone: no backup', async () => {
    lyria.synthesize.mockRejectedValue(audioFailure(AudioFailureCode.PROVIDER_UNAVAILABLE));

    await expect(
      manager.execute({ ...input, model: 'lyria-3-clip-preview' }),
    ).rejects.toMatchObject({ code: AudioFailureCode.PROVIDER_UNAVAILABLE });
    expect(lyria.synthesize).toHaveBeenCalledTimes(1);
  });

  it('follows the first and backup models the admin saved', async () => {
    const saved: Record<string, string> = {
      'media.music.firstModel': 'lyria-5',
      'media.music.backupModel': 'lyria-4',
    };
    const tuned = new AudioExecutionManager(
      payg as never,
      new AudioSettingsService({ readMediaSetting: (key: string) => saved[key] } as never),
    );
    lyria.synthesize.mockRejectedValueOnce(audioFailure(AudioFailureCode.PROVIDER_UNAVAILABLE));

    const result = await tuned.execute({ ...input, model: 'lyria-5' });

    expect(result.answered.model).toBe('lyria-4');
  });
});
