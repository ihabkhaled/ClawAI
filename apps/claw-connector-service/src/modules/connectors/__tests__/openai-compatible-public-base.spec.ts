import { vi } from 'vitest';
import { getConnectorPreset } from '@claw/shared-utilities';

import { outboundResolution } from '../../../common/constants/outbound.constants';
import { ConnectorStatus } from '../../../generated/prisma';
import { DEFAULT_PROVIDER_AUTH_HEADER } from '../constants/provider-auth-header.constants';
import { OpenAICompatibleAdapter } from '../managers/adapters/openai-compatible.adapter';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({ ENCRYPTION_KEY: 'a'.repeat(64) }) },
}));

/**
 * ADR-245: a provider definition's base URL is accepted only as public https. The DTO reads
 * text; at request time the resolved addresses decide. A connector that types its own base keeps
 * the connector rule.
 */
describe('OpenAICompatibleAdapter with a provider definition base', () => {
  const preset = getConnectorPreset('GROQ');
  const original = outboundResolution.resolve;
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{"data":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    // Every name now resolves inside the network.
    outboundResolution.resolve = (): Promise<string[]> => Promise.resolve(['10.20.30.40']);
  });

  afterEach(() => {
    outboundResolution.resolve = original;
    vi.unstubAllGlobals();
  });

  const adapter = (): OpenAICompatibleAdapter => {
    if (preset === undefined) throw new Error('no preset');
    return new OpenAICompatibleAdapter(
      { ...preset, defaultBaseUrl: 'https://api.custom-lab.example/v1' },
      DEFAULT_PROVIDER_AUTH_HEADER,
      'https://api.custom-lab.example/v1',
    );
  };

  it('sends nothing, and no key, when the definition host resolves inside', async () => {
    const health = await adapter().healthCheck({ provider: 'CUSTOM', apiKey: 'k' });

    expect(health.status).toBe(ConnectorStatus.DOWN);
    expect(health.errorMessage).toMatch(/private or reserved/u);
    await expect(adapter().syncModels({ provider: 'CUSTOM', apiKey: 'k' })).rejects.toThrow(
      /private or reserved/u,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still reaches a connector's own private base", async () => {
    await adapter().syncModels({
      provider: 'CUSTOM',
      apiKey: 'k',
      baseUrl: 'http://litellm.corp.example:4000/v1',
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('litellm.corp.example:4000');
  });
});
