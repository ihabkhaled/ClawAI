import { type Mock, vi } from 'vitest';
import { PaygSurface } from '@claw/shared-types';

// A helper call made through `generate` thinks at the model's lowest level, not at the provider's own default.

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import { SamplingParameterSupportManager } from '../managers/sampling-parameter-support.manager';
import { ProviderStreamExecutor } from '../managers/provider-stream-executor.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { InternalGenerateArgs } from '../types/internal-generate.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

const { appConfigGet, effortValues, effortSwitch } = vi.hoisted(() => ({
  appConfigGet: vi.fn(),
  effortValues: vi.fn(),
  effortSwitch: { lowestByDefault: true },
}));

vi.mock('../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { isExposed: vi.fn().mockResolvedValue(true) };
  }),
}));
vi.mock('../clients/model-capability.client', () => ({
  ModelCapabilityClient: vi.fn(function () {
    return { resolveEffortValues: effortValues };
  }),
}));
vi.mock('../../tunable-settings/utilities/chat-setting-reader.utility', () => ({
  readChatSetting: (_reader: unknown, definition: { key: string; default: unknown }): unknown =>
    definition.key === 'chat.lowestEffortByDefault'
      ? effortSwitch.lowestByDefault
      : definition.default,
}));
vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  httpStream: vi.fn(),
}));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };

const connector = {
  ok: true,
  status: 200,
  data: { baseUrl: 'https://provider.invalid/v1', apiKey: 'k' },
};
const ok = {
  ok: true,
  status: 200,
  data: {
    choices: [{ message: { content: 'answer' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
  },
};
const refused = {
  ok: false,
  status: 400,
  data: { error: { message: 'Unsupported reasoning_effort' } },
};

describe('internal generate default effort', () => {
  let access: ReturnType<typeof createFakePaygAccessControl>;
  let manager: ChatExecutionManager;
  let replies: unknown[];

  beforeEach(() => {
    vi.clearAllMocks();
    effortSwitch.lowestByDefault = true;
    SamplingParameterSupportManager.forgetAll();
    effortValues.mockResolvedValue(['none', 'low', 'high']);
    appConfigGet.mockReturnValue({
      CONNECTOR_SERVICE_URL: 'http://connector:4011',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
    });
    replies = [ok];
    httpRequest.mockReset();
    httpRequest.mockImplementation(async (options: { url: string }) =>
      options.url.includes('/internal/connectors/config') ? connector : replies.shift(),
    );
    access = createFakePaygAccessControl();
    const stream = new Proxy({}, { get: () => vi.fn() }) as unknown as ChatStreamService;
    manager = new ChatExecutionManager(
      {} as unknown as ContextAssemblyManager,
      {} as unknown as QualityCheckManager,
      { setExecutionManager: vi.fn() } as unknown as JudgeRefereeManager,
      stream,
      {} as unknown as SearchFirstManager,
      access as unknown as AccessControlService,
      {} as unknown as GeminiFilesApiManager,
      undefined,
      new ProviderStreamExecutor(stream),
      {} as unknown as StreamCancellationService,
    );
  });

  const generate = (overrides: Partial<InternalGenerateArgs> = {}): Promise<unknown> =>
    manager.generateOnce({
      userId: 'user-1',
      requestId: 'req-1',
      surface: PaygSurface.THREADS,
      provider: 'OPENAI',
      model: 'model-1',
      systemPrompt: 'system',
      userPrompt: 'user',
      ...overrides,
    });
  const bodies = (): Record<string, unknown>[] =>
    httpRequest.mock.calls
      .map((call) => call[0].body as Record<string, unknown> | undefined)
      .filter((body): body is Record<string, unknown> => body !== undefined);

  it('sends the lowest level the model takes', async () => {
    await generate();
    expect(bodies()[0]?.['reasoning_effort']).toBe('none');
  });

  it('sends it as an object to OpenRouter', async () => {
    await generate({ provider: 'OPENROUTER' });
    expect(bodies()[0]?.['reasoning']).toEqual({ effort: 'none' });
  });

  it.each([
    ['the caller asked to think', {}, { thinking: true }],
    ['the model lists no level', { values: [] }, {}],
    ['the default is switched off', { off: true }, {}],
  ])(
    'sends nothing when %s',
    async (_name, setup: { values?: never[]; off?: boolean }, overrides) => {
      if (setup.values !== undefined) effortValues.mockResolvedValue(setup.values);
      if (setup.off === true) effortSwitch.lowestByDefault = false;
      await generate(overrides);
      expect(bodies()[0]).not.toHaveProperty('reasoning_effort');
    },
  );

  it('resends once without a refused level, holding and charging once', async () => {
    replies = [refused, ok, ok];
    await generate();
    await generate();
    expect(bodies().map((body) => body['reasoning_effort'])).toEqual(['none', undefined, 'low']);
    expect(access.releaseCredit).toHaveBeenCalledTimes(1);
    expect(access.finalizeCredit).toHaveBeenCalledTimes(2);
  });

  it('does not loop when the resend is refused too', async () => {
    replies = [refused, refused, ok];
    await expect(generate()).rejects.toThrow();
    expect(bodies()).toHaveLength(2);
    expect(access.finalizeCredit).not.toHaveBeenCalled();
  });
});
