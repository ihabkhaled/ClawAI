import { vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import type { RuntimeStartDto } from '../../dto/runtime-v2.dto';
import { runtimeV2Sha256 } from '../../utilities/runtime-v2-identity.utility';
import { RuntimeV2AccessService } from '../runtime-v2-access.service';

const { httpRequest, appConfigGet } = vi.hoisted(() => ({
  httpRequest: vi.fn(),
  appConfigGet: vi.fn(),
}));
vi.mock('../../../../common/utilities/http-client.utility', () => ({ httpRequest }));
vi.mock('../../../../common/utilities/inter-service-auth.utility', () => ({
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const toolDefinitions = [
  {
    schemaVersion: '2.0' as const,
    name: 'workspace.read',
    version: '1.0.0',
    description: 'Read a bounded fixture.',
    operations: ['read'],
    riskClasses: ['inspect' as const],
    targetIds: ['runtime_target_00001'],
    inputSchema: { type: 'object', additionalProperties: false },
  },
];
const request = (overrides: Partial<RuntimeStartDto> = {}): RuntimeStartDto => ({
  schemaVersion: '2.0',
  threadId: 'runtime_thread_00001',
  clientRequestId: 'runtime_request_00001',
  idempotencyKey: 'runtime_idempotency_1',
  prompt: 'p'.repeat(40),
  manifestHash: `sha256:${'a'.repeat(64)}`,
  toolCatalogHash: runtimeV2Sha256(JSON.stringify(toolDefinitions)),
  toolDefinitions,
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
  epochs: { account: 1, workspace: 2, target: 3, policy: 4 },
  budget: {
    maxModelTurns: 4,
    maxToolCalls: 4,
    maxToolRounds: 2,
    maxRepairAttempts: 1,
    maxRuntimeMs: 60_000,
    maxOutputBytes: 65_536,
    maxToolResultBytes: 32_768,
  },
  ...overrides,
});

describe('RuntimeV2AccessService carriers', () => {
  let accessControl: {
    assertCanSendMessage: ReturnType<typeof vi.fn>;
    assertResearchAccess: ReturnType<typeof vi.fn>;
    hasResearchAccess: ReturnType<typeof vi.fn>;
  };
  let service: RuntimeV2AccessService;

  beforeEach(() => {
    appConfigGet.mockReturnValue({ AUTH_SERVICE_URL: 'http://auth.test' });
    httpRequest.mockReset();
    httpRequest.mockImplementation(async (options: { body: { requestId: string } }) => ({
      ok: true,
      status: 200,
      data: {
        requestId: options.body.requestId,
        planId: null,
        estimatedTokens: 1_000,
        reservationId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
        replayed: false,
        adminBypass: false,
      },
    }));
    accessControl = {
      assertCanSendMessage: vi.fn(async () => ({})),
      assertResearchAccess: vi.fn(async () => {}),
      hasResearchAccess: vi.fn(async () => true),
    };
    service = new RuntimeV2AccessService(accessControl as never);
  });

  const estimate = (): number =>
    (httpRequest.mock.calls[0]?.[0] as { body: { estimatedTokens: number } }).body.estimatedTokens;

  it('counts the prompt alone as before when there is no context', async () => {
    await service.reserveStart('u1', request());
    const without = estimate();
    httpRequest.mockClear();
    await service.reserveStart('u1', request({ workspaceContext: 'c'.repeat(400) }));
    // 400 characters at four per token: 100 more tokens for the admission to see.
    expect(estimate()).toBe(without + 100);
  });

  it('gates a named mode with the plan unlock and the research permission', async () => {
    await expect(service.gateResearch('u1', ResearchMode.SEARCH)).resolves.toBe(
      ResearchMode.SEARCH,
    );
    expect(accessControl.assertCanSendMessage).toHaveBeenCalledWith('u1', {
      requireFeature: 'allowResearchMode',
    });
    expect(accessControl.assertResearchAccess).toHaveBeenCalledWith('u1');
  });

  it('refuses a named mode when the plan or permission refuses', async () => {
    accessControl.assertCanSendMessage.mockRejectedValue(new Error('PLAN_FEATURE_DISABLED'));
    await expect(service.gateResearch('u1', ResearchMode.SEARCH_FETCH)).rejects.toThrow(
      'PLAN_FEATURE_DISABLED',
    );
    expect(accessControl.assertResearchAccess).not.toHaveBeenCalled();
  });

  it('turns AUTO into NONE on a plan without research and never refuses it', async () => {
    accessControl.hasResearchAccess.mockResolvedValue(false);
    await expect(service.gateResearch('u1', ResearchMode.AUTO)).resolves.toBe(ResearchMode.NONE);
    accessControl.hasResearchAccess.mockResolvedValue(true);
    await expect(service.gateResearch('u1', ResearchMode.AUTO)).resolves.toBe(ResearchMode.AUTO);
    expect(accessControl.assertCanSendMessage).not.toHaveBeenCalled();
  });

  it('lets NONE through untouched', async () => {
    await expect(service.gateResearch('u1', ResearchMode.NONE)).resolves.toBe(ResearchMode.NONE);
    expect(accessControl.assertResearchAccess).not.toHaveBeenCalled();
  });
});
