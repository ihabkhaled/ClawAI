// B6b — capability routing unit tests.
//
// Proves the two things the routing decision must never get wrong:
//   - GEMINI is preferred over OPENAI regardless of snapshot order
//   - a model with no AUDIO modality is not treated as capable

import { afterEach, beforeEach, describe, expect, it, type MockedFunction, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { httpGet } from '@claw/shared-utilities';
import { TranscriptionCapabilityClient } from '../transcription-capability.client';
import { type TranscriptionSnapshotResponse } from '../../types/transcription.types';
import {
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  httpGet: vi.fn(),
  declaredHost: vi.fn(() => new Set(['connector-service:4003'])),
}));

const localConfig = vi.hoisted(() => ({ base: '' }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      CONNECTOR_SERVICE_URL: 'http://connector-service:4003',
      INTER_SERVICE_AUTH_TOKEN: 'service-secret-token-0000000000',
      LOCAL_SPEECH_BASE_URL: localConfig.base,
    })),
  },
}));

const mockedHttpGet = httpGet as MockedFunction<typeof httpGet>;

const snapshot = (models: TranscriptionSnapshotResponse['models']): TranscriptionSnapshotResponse =>
  ({ models }) as TranscriptionSnapshotResponse;

describe('TranscriptionCapabilityClient', () => {
  let client: TranscriptionCapabilityClient;

  beforeEach(() => {
    vi.clearAllMocks();
    TranscriptionCapabilityClient.invalidate();
    client = new TranscriptionCapabilityClient(createSettingsReader());
  });

  const GEMINI_FIRST = { provider: 'GEMINI', model: 'gemini-transcribe-1' };
  const GROQ = { provider: 'GROQ', model: 'whisper-large-v3-turbo' };
  const OPENAI = { provider: 'OPENAI', model: 'gpt-transcribe' };

  it('prefers GEMINI over OPENAI even when OpenAI rows come first', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([
        { provider: 'OPENAI', modelKey: 'gpt-4o', modalitiesIn: ['TEXT', 'AUDIO'] },
        { provider: 'GEMINI', modelKey: 'gemini-2.5-flash', modalitiesIn: ['TEXT', 'AUDIO'] },
      ]),
    );

    await expect(client.findCapableModel()).resolves.toEqual(GEMINI_FIRST);
  });

  it('orders the dedicated transcribers Gemini, Groq, OpenAI by default', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([
        { provider: 'OPENAI', modelKey: 'gpt-4o', modalitiesIn: ['TEXT'] },
        { provider: 'GROQ', modelKey: 'llama', modalitiesIn: ['TEXT'] },
        { provider: 'GEMINI', modelKey: 'gemini-text', modalitiesIn: ['TEXT'] },
      ]),
    );

    await expect(client.findCapableModels()).resolves.toEqual([GEMINI_FIRST, GROQ, OPENAI]);
  });

  it('follows the admin order in file.stt.providerOrder', async () => {
    const reader = createSettingsReader(async () => [
      storedRow('file.stt.providerOrder', 'openai-groq-gemini'),
    ]);
    await reader.refresh();
    mockedHttpGet.mockResolvedValue(
      snapshot([
        { provider: 'GEMINI', modelKey: 'gemini-text', modalitiesIn: ['TEXT'] },
        { provider: 'GROQ', modelKey: 'llama', modalitiesIn: ['TEXT'] },
        { provider: 'OPENAI', modelKey: 'gpt-4o', modalitiesIn: ['TEXT'] },
      ]),
    );

    await expect(new TranscriptionCapabilityClient(reader).findCapableModels()).resolves.toEqual([
      OPENAI,
      GROQ,
      GEMINI_FIRST,
    ]);
  });

  it('never offers a provider whose connector has no row at all', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([{ provider: 'GROQ', modelKey: 'llama', modalitiesIn: ['TEXT'] }]),
    );

    await expect(client.findCapableModels()).resolves.toEqual([GROQ]);
  });

  it('offers the dedicated transcriber of a configured provider even when none of its rows hears audio', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([
        { provider: 'GEMINI', modelKey: 'gemini-text', modalitiesIn: ['TEXT', 'IMAGE_INPUT'] },
        { provider: 'OPENAI', modelKey: 'gpt-4o-mini', modalitiesIn: ['TEXT'] },
      ]),
    );

    await expect(client.findCapableModel()).resolves.toEqual(GEMINI_FIRST);
  });

  it('falls back to OPENAI when only OpenAI is configured', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([{ provider: 'OPENAI', modelKey: 'gpt-4o-audio', modalitiesIn: ['TEXT', 'AUDIO'] }]),
    );

    await expect(client.findCapableModel()).resolves.toEqual(OPENAI);
  });

  it('accepts the raw supportsAudio flag when the snapshot exposes it', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([{ provider: 'GEMINI', modelKey: 'gemini-flash', supportsAudio: true }]),
    );

    await expect(client.findCapableModels()).resolves.toEqual([
      GEMINI_FIRST,
      { provider: 'GEMINI', model: 'gemini-flash' },
    ]);
  });

  it('ignores an audio-capable provider that has no adapter', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([{ provider: 'ANTHROPIC', modelKey: 'claude-audio', modalitiesIn: ['AUDIO'] }]),
    );

    await expect(client.findCapableModel()).resolves.toBeNull();
  });

  it('returns null instead of throwing when connector-service is unreachable', async () => {
    mockedHttpGet.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(client.findCapableModel()).resolves.toBeNull();
  });

  it('sends the service token on the models-snapshot read (connector guards every internal route)', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([{ provider: 'GEMINI', modelKey: 'gemini-flash', modalitiesIn: ['AUDIO'] }]),
    );

    await client.findCapableModel();

    expect(mockedHttpGet).toHaveBeenCalledWith(
      'http://connector-service:4003/api/v1/internal/connectors/models-snapshot?view=audio',
      expect.objectContaining({
        headers: { Authorization: 'Service service-secret-token-0000000000' },
      }),
      expect.anything(),
    );
  });

  it('caches the answer so a batch of uploads makes one snapshot call', async () => {
    mockedHttpGet.mockResolvedValue(
      snapshot([{ provider: 'GEMINI', modelKey: 'gemini-flash', modalitiesIn: ['AUDIO'] }]),
    );

    await client.findCapableModel();
    await client.findCapableModel();
    await new TranscriptionCapabilityClient(createSettingsReader()).findCapableModel();

    expect(mockedHttpGet).toHaveBeenCalledTimes(1);
  });

  it('rejects a connector config with no API key', async () => {
    mockedHttpGet.mockResolvedValue({ provider: 'GEMINI', apiKey: '' });

    await expect(client.fetchConnectorConfig('GEMINI')).rejects.toThrow(
      'Connector GEMINI returned no API key',
    );
  });

  describe('findCapableModels', () => {
    it('returns every provider in priority order, not just the first', async () => {
      mockedHttpGet.mockResolvedValue(
        snapshot([
          { provider: 'OPENAI', modelKey: 'gpt-4o-audio', modalitiesIn: ['AUDIO'] },
          { provider: 'GEMINI', modelKey: 'gemini-2.5-flash', modalitiesIn: ['AUDIO'] },
        ]),
      );

      await expect(client.findCapableModels()).resolves.toEqual([
        GEMINI_FIRST,
        OPENAI,
        { provider: 'GEMINI', model: 'gemini-2.5-flash' },
      ]);
    });

    it('returns only the providers that actually have an audio-capable row', async () => {
      mockedHttpGet.mockResolvedValue(
        snapshot([{ provider: 'GEMINI', modelKey: 'gemini-2.5-flash', modalitiesIn: ['AUDIO'] }]),
      );

      await expect(client.findCapableModels()).resolves.toEqual([
        GEMINI_FIRST,
        { provider: 'GEMINI', model: 'gemini-2.5-flash' },
      ]);
    });

    // Prod 2026-09-25: the snapshot's first GEMINI audio row was
    // models/antigravity-preview-05-2026 and every voice note went there.
    it('ranks a stable flash model ahead of the preview row the snapshot lists first', async () => {
      mockedHttpGet.mockResolvedValue(
        snapshot([
          {
            provider: 'GEMINI',
            modelKey: 'models/antigravity-preview-05-2026',
            modalitiesIn: ['TEXT', 'AUDIO'],
          },
          { provider: 'GEMINI', modelKey: 'models/gemini-2.5-pro', modalitiesIn: ['AUDIO'] },
          { provider: 'GEMINI', modelKey: 'models/gemini-2.5-flash', modalitiesIn: ['AUDIO'] },
          { provider: 'OPENAI', modelKey: 'gpt-4o-audio', modalitiesIn: ['AUDIO'] },
        ]),
      );

      await expect(client.findCapableModels()).resolves.toEqual([
        GEMINI_FIRST,
        OPENAI,
        { provider: 'GEMINI', model: 'models/gemini-2.5-flash' },
        { provider: 'GEMINI', model: 'models/gemini-2.5-pro' },
      ]);
    });

    it('returns an empty list, not null, when nothing is capable', async () => {
      mockedHttpGet.mockResolvedValue(snapshot([]));

      await expect(client.findCapableModels()).resolves.toEqual([]);
    });

    it('caches the whole list, matching findCapableModel', async () => {
      mockedHttpGet.mockResolvedValue(
        snapshot([{ provider: 'GEMINI', modelKey: 'gemini-2.5-flash', modalitiesIn: ['AUDIO'] }]),
      );

      await client.findCapableModels();
      await client.findCapableModels();

      expect(mockedHttpGet).toHaveBeenCalledTimes(1);
    });
  });

  describe('LOCAL candidate (ADR-128)', () => {
    beforeEach(() => {
      localConfig.base = 'http://speech:8000';
    });

    afterEach(() => {
      localConfig.base = '';
    });

    it('appends LOCAL AFTER every cloud candidate when the container is healthy', async () => {
      mockedHttpGet
        .mockResolvedValueOnce(
          snapshot([
            { provider: 'GEMINI', modelKey: 'gemini-2.5-flash', modalitiesIn: ['AUDIO'] },
            { provider: 'OPENAI', modelKey: 'gpt-4o-audio', modalitiesIn: ['AUDIO'] },
          ]),
        )
        .mockResolvedValueOnce('OK');

      const all = await client.findCapableModels();

      expect(all.map((c) => c.provider)).toEqual(['GEMINI', 'OPENAI', 'GEMINI', 'LOCAL']);
      expect(all[3]).toEqual({ provider: 'LOCAL', model: 'Systran/faster-whisper-small' });
      expect(mockedHttpGet.mock.calls[1]?.[0]).toBe('http://speech:8000/health');
    });

    it('is the ONLY candidate when no cloud connector is audio-capable', async () => {
      mockedHttpGet
        .mockResolvedValueOnce(
          snapshot([{ provider: 'ANTHROPIC', modelKey: 'claude-text', modalitiesIn: ['TEXT'] }]),
        )
        .mockResolvedValueOnce('OK');

      await expect(client.findCapableModel()).resolves.toEqual({
        provider: 'LOCAL',
        model: 'Systran/faster-whisper-small',
      });
    });

    it('is still offered when connector-service is down', async () => {
      mockedHttpGet
        .mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
        .mockResolvedValueOnce('OK');

      await expect(client.findCapableModels()).resolves.toEqual([
        { provider: 'LOCAL', model: 'Systran/faster-whisper-small' },
      ]);
    });

    it('is not offered when the container does not answer its health check', async () => {
      mockedHttpGet
        .mockResolvedValueOnce(snapshot([]))
        .mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND speech'));

      await expect(client.findCapableModels()).resolves.toEqual([]);
    });

    it('is off when LOCAL_SPEECH_BASE_URL is blank (no probe at all)', async () => {
      localConfig.base = '  ';
      mockedHttpGet.mockResolvedValueOnce(snapshot([]));

      await expect(client.findCapableModels()).resolves.toEqual([]);
      expect(mockedHttpGet).toHaveBeenCalledTimes(1);
    });

    it('builds LOCAL config without asking connector-service, with an inert key', async () => {
      await expect(client.fetchConnectorConfig('LOCAL')).resolves.toEqual({
        provider: 'LOCAL',
        apiKey: 'local',
        baseUrl: 'http://speech:8000/v1',
      });
      expect(mockedHttpGet).not.toHaveBeenCalled();
    });

    it('does not double the /v1 an operator already wrote', async () => {
      localConfig.base = 'http://proxy/v1/';

      const config = await client.fetchConnectorConfig('LOCAL');

      expect(config.baseUrl).toBe('http://proxy/v1');
    });

    it('sends the Service token on the connector config request and never logs it', async () => {
      mockedHttpGet.mockResolvedValueOnce({ provider: 'GEMINI', apiKey: 'k', baseUrl: null });
      const logSpies = [
        vi.spyOn(Logger.prototype, 'log'),
        vi.spyOn(Logger.prototype, 'warn'),
        vi.spyOn(Logger.prototype, 'error'),
        vi.spyOn(Logger.prototype, 'debug'),
      ];

      await client.fetchConnectorConfig('GEMINI');

      const [url, config] = mockedHttpGet.mock.calls[0] ?? [];
      expect(url).toBe(
        'http://connector-service:4003/api/v1/internal/connectors/config?provider=GEMINI',
      );
      expect(config?.headers).toEqual({
        Authorization: 'Service service-secret-token-0000000000',
      });
      for (const spy of logSpies) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain('service-secret-token');
      }
    });

    it('refuses LOCAL config when the base URL is blank', async () => {
      localConfig.base = '';

      await expect(client.fetchConnectorConfig('LOCAL')).rejects.toThrow(
        'Local speech is not configured',
      );
    });
  });

  describe('findPreferredModels (a chunk caller picks)', () => {
    const rows = snapshot([
      { provider: 'GEMINI', modelKey: 'models/gemini-2.5-flash-lite', modalitiesIn: ['AUDIO'] },
      { provider: 'GEMINI', modelKey: 'models/gemini-2.5-flash', modalitiesIn: ['AUDIO'] },
      { provider: 'GEMINI', modelKey: 'models/gemini-3.5-flash', modalitiesIn: ['AUDIO'] },
      { provider: 'GEMINI', modelKey: 'models/gemini-text', modalitiesIn: ['TEXT'] },
    ]);

    it('answers from the snapshot the walk uses, in the caller order, skipping what it does not list', async () => {
      mockedHttpGet.mockResolvedValue(rows);

      const picks = await client.findPreferredModels([
        { provider: 'GEMINI', model: 'gemini-3.5-flash' },
        { provider: 'GEMINI', model: 'gemini-text' },
        { provider: 'GEMINI', model: 'gemini-nope' },
        { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
      ]);

      expect(picks).toEqual([
        { provider: 'GEMINI', model: 'models/gemini-3.5-flash' },
        { provider: 'GEMINI', model: 'models/gemini-2.5-flash-lite' },
      ]);
    });

    it('reads the snapshot once for the walk and the picks together', async () => {
      mockedHttpGet.mockResolvedValue(rows);

      await client.findCapableModels();
      await client.findPreferredModels([{ provider: 'GEMINI', model: 'gemini-2.5-flash' }]);

      expect(mockedHttpGet).toHaveBeenCalledTimes(1);
    });

    it('is empty when the snapshot cannot be read, so the walk simply runs', async () => {
      mockedHttpGet.mockRejectedValue(new Error('connector down'));

      await expect(
        client.findPreferredModels([{ provider: 'GEMINI', model: 'gemini-2.5-flash' }]),
      ).resolves.toEqual([]);
    });
  });
});
