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
const clients = vi.hoisted(() => ({
  xai: { synthesize: vi.fn() },
  openrouter: { synthesize: vi.fn() },
  gemini: { synthesize: vi.fn() },
}));

vi.mock('@common/utilities', () => http);
vi.mock('../../constants/audio-provider-clients.constants', () => ({
  AUDIO_CLIENTS: new Map([
    ['SPEECH:AUDIO_XAI', clients.xai],
    ['SPEECH:AUDIO_OPENROUTER', clients.openrouter],
    ['SPEECH:AUDIO_GEMINI', clients.gemini],
  ]),
}));

const HOLD = {
  metered: true,
  reservationId: 'res-1',
  heldMicroUsd: 1_000,
  maxOutputTokens: 400,
  clamped: false,
  availableAfterMicroUsd: 0,
  reason: null,
};

const answer = {
  bytes: Buffer.from('mp3'),
  mimeType: 'audio/mpeg',
  durationSeconds: null,
  usage: null,
};

describe('AudioExecutionManager speech chain', () => {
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
      kind: AudioKind.SPEECH,
      provider: 'AUDIO_AUTO',
      model: 'auto',
      prompt: 'Hello there',
      voice: '',
      format: 'mp3',
      isCancelled: () => Promise.resolve(false),
      onHoldReserved: vi.fn(),
    };
    http.httpGet.mockResolvedValue({ provider: 'X', apiKey: 'k', baseUrl: null });
    http.httpPost.mockResolvedValue({ fileId: 'file-1' });
    clients.xai.synthesize.mockResolvedValue(answer);
    clients.openrouter.synthesize.mockResolvedValue(answer);
    clients.gemini.synthesize.mockResolvedValue({
      ...answer,
      mimeType: 'audio/wav',
      usage: { promptTokens: 7, completionTokens: 50 },
    });
  });

  it('lists xAI, ElevenLabs through OpenRouter, then the two Gemini voices, and no OpenAI model', () => {
    expect(
      new AudioSettingsService().speechChain().map((entry) => `${entry.provider}:${entry.model}`),
    ).toEqual([
      'AUDIO_XAI:grok-tts',
      'AUDIO_OPENROUTER:elevenlabs/eleven-v4-turbo',
      'AUDIO_GEMINI:gemini-3.8-flash-tts',
      'AUDIO_GEMINI:gemini-3.8-flash-lite-tts',
    ]);
  });

  it('uses the first voice and bills it per character with no second call', async () => {
    const result = await manager.execute(input);

    expect(clients.xai.synthesize).toHaveBeenCalledTimes(1);
    expect(clients.openrouter.synthesize).not.toHaveBeenCalled();
    expect(payg.reserve).toHaveBeenCalledTimes(1);
    expect(payg.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'GROK',
        model: 'grok-tts',
        surface: 'TTS',
        ttsCharacters: 11,
        requestId: 'audio:gen-1:AUDIO_XAI:grok-tts',
      }),
    );
    expect(result.settlement.calls).toEqual({ toolCalls: 0, ttsCharacters: 11 });
    expect(payg.release).not.toHaveBeenCalled();
  });

  it('moves to the next voice after a failure, releases the failed hold and charges only the answer', async () => {
    clients.xai.synthesize.mockRejectedValue(new Error('down'));

    const result = await manager.execute(input);

    expect(clients.openrouter.synthesize).toHaveBeenCalledTimes(1);
    expect(payg.reserve).toHaveBeenCalledTimes(2);
    expect(payg.release).toHaveBeenCalledTimes(1);
    expect(payg.finalize).not.toHaveBeenCalled();
    expect(payg.reserve).toHaveBeenLastCalledWith(
      expect.objectContaining({
        provider: 'OPENROUTER',
        model: 'elevenlabs/eleven-v4-turbo',
        requestId: 'audio:gen-1:AUDIO_OPENROUTER:elevenlabs/eleven-v4-turbo',
      }),
    );
    expect(result.settlement.calls).toEqual({ toolCalls: 0, ttsCharacters: 11 });
  });

  it('skips a voice with no connector before any hold', async () => {
    http.httpGet.mockImplementation((url: string) =>
      url.includes('provider=GROK')
        ? Promise.reject(new Error('no connector'))
        : Promise.resolve({ provider: 'X', apiKey: 'k', baseUrl: null }),
    );

    await manager.execute(input);

    expect(clients.xai.synthesize).not.toHaveBeenCalled();
    expect(payg.reserve).toHaveBeenCalledTimes(1);
    expect(clients.openrouter.synthesize).toHaveBeenCalledTimes(1);
  });

  it('skips a voice with no price row and never serves it free', async () => {
    payg.reserve
      .mockRejectedValueOnce(
        new PaygCreditExhaustedError(BillingErrorCode.PAYG_MODEL_UNPRICED, 0, null),
      )
      .mockResolvedValue(HOLD);

    await manager.execute(input);

    expect(clients.xai.synthesize).not.toHaveBeenCalled();
    expect(clients.openrouter.synthesize).toHaveBeenCalledTimes(1);
  });

  it('stops on a credit refusal instead of trying the next voice', async () => {
    payg.reserve.mockRejectedValue(
      new PaygCreditExhaustedError(BillingErrorCode.PAYG_CREDIT_EXHAUSTED, 0, 5),
    );

    await expect(manager.execute(input)).rejects.toMatchObject({ status: 402 });
    expect(payg.reserve).toHaveBeenCalledTimes(1);
  });

  it('stops when the text is refused, since another vendor would refuse it too', async () => {
    clients.xai.synthesize.mockRejectedValue(
      audioFailure(AudioFailureCode.CONTENT_REJECTED, 'refused'),
    );

    await expect(manager.execute(input)).rejects.toMatchObject({
      code: AudioFailureCode.CONTENT_REJECTED,
    });
    expect(clients.openrouter.synthesize).not.toHaveBeenCalled();
  });

  it('falls to Gemini with its own voice and bills its tokens', async () => {
    clients.xai.synthesize.mockRejectedValue(new Error('down'));
    clients.openrouter.synthesize.mockRejectedValue(new Error('down'));

    const result = await manager.execute({ ...input, voice: 'Puck' });

    expect(clients.gemini.synthesize.mock.calls[0]?.[1]).toMatchObject({
      model: 'gemini-3.8-flash-tts',
      voice: 'Puck',
    });
    expect(result.settlement.usage).toMatchObject({ promptTokens: 7, completionTokens: 50 });
  });

  it('gives xAI and OpenRouter an empty voice so each uses its own default', async () => {
    await manager.execute({ ...input, voice: 'Puck' });

    expect(clients.xai.synthesize.mock.calls[0]?.[1]).toMatchObject({ voice: '' });
  });

  it('fails with the last error when every voice fails', async () => {
    for (const client of Object.values(clients)) {
      client.synthesize.mockRejectedValue(new Error('down'));
    }

    await expect(manager.execute(input)).rejects.toThrow('down');
    expect(payg.finalize).not.toHaveBeenCalled();
  });
  it('keeps the picked voice for the vendor that owns it and drops it for the others', async () => {
    await manager.execute({ ...input, voice: 'rex' });
    expect(clients.xai.synthesize.mock.calls[0]?.[1]).toMatchObject({ voice: 'rex' });

    clients.xai.synthesize.mockRejectedValue(new Error('down'));
    clients.openrouter.synthesize.mockRejectedValue(new Error('down'));
    await manager.execute({ ...input, voice: 'rex' });
    expect(clients.openrouter.synthesize.mock.calls[0]?.[1]).toMatchObject({ voice: '' });
    expect(clients.gemini.synthesize.mock.calls[0]?.[1]).toMatchObject({ voice: 'Kore' });
  });

  it('hands the language and speed to the first voice and records who answered', async () => {
    const result = await manager.execute({ ...input, language: 'ar-EG', speed: 1.1 });

    expect(clients.xai.synthesize.mock.calls[0]?.[1]).toMatchObject({
      language: 'ar-EG',
      speed: 1.1,
      timeoutMs: 180_000,
    });
    expect(result.answered).toEqual({
      provider: 'AUDIO_XAI',
      model: 'grok-tts',
      voice: 'eve',
    });
  });

  it('records the fallback that spoke, with the voice it used', async () => {
    clients.xai.synthesize.mockRejectedValue(new Error('down'));
    clients.openrouter.synthesize.mockRejectedValue(new Error('down'));

    const result = await manager.execute({ ...input, voice: 'Puck' });

    expect(result.answered).toEqual({
      provider: 'AUDIO_GEMINI',
      model: 'gemini-3.8-flash-tts',
      voice: 'Puck',
    });
  });

  it('follows the order the admin saved and skips a model no adapter serves', async () => {
    const saved: Record<string, string> = {
      'media.speech.voice1Model': 'gemini-3.8-flash-tts',
      'media.speech.voice2Model': 'no-such-voice',
      'media.speech.voice3Model': 'elevenlabs/eleven-v4-turbo',
      'media.speech.voice4Model': 'gemini-3.8-flash-tts',
    };
    const ordered = new AudioExecutionManager(
      payg as never,
      new AudioSettingsService({ readMediaSetting: (key: string) => saved[key] } as never),
    );
    clients.gemini.synthesize.mockRejectedValue(new Error('down'));

    await ordered.execute(input);

    expect(clients.gemini.synthesize).toHaveBeenCalledTimes(1);
    expect(clients.xai.synthesize).not.toHaveBeenCalled();
    expect(clients.openrouter.synthesize).toHaveBeenCalledTimes(1);
  });

  it('uses the chunk size and the wait the admin saved', async () => {
    const saved: Record<string, number> = {
      'media.speech.chunkLetters': 700,
      'media.speech.timeoutSeconds': 90,
    };
    const tuned = new AudioExecutionManager(
      payg as never,
      new AudioSettingsService({ readMediaSetting: (key: string) => saved[key] } as never),
    );

    await tuned.execute(input);

    expect(clients.xai.synthesize.mock.calls[0]?.[1]).toMatchObject({
      chunkCharacters: 700,
      timeoutMs: 90_000,
    });
  });

  it('releases the hold of every vendor that failed, so nothing is left open', async () => {
    for (const client of Object.values(clients)) {
      client.synthesize.mockRejectedValue(new Error('down'));
    }

    await expect(manager.execute(input)).rejects.toThrow('down');

    expect(payg.release).toHaveBeenCalledTimes(payg.reserve.mock.calls.length);
  });
});
