import { type Mock, vi } from 'vitest';
import { RoutingMode } from '../../../generated/prisma';
import { CapabilityRouterManager } from '../managers/capability-router.manager';
import { type CloudRouterManager } from '../managers/cloud-router.manager';
import { type CloudRouterEligibilityManager } from '../managers/cloud-router-eligibility.manager';
import { type CloudRouterPromptManager } from '../managers/cloud-router-prompt.manager';
import { ComplexityClassifierManager } from '../managers/complexity-classifier.manager';
import { ImageDetectionManager } from '../managers/image-detection.manager';
import { type NamedModelRequestManager } from '../managers/named-model-request.manager';
import { type OllamaRouterManager } from '../managers/ollama-router.manager';
import { type PromptBuilderManager } from '../managers/prompt-builder.manager';
import { RoutingManager } from '../managers/routing.manager';
import { type TurnIntentManager } from '../managers/turn-intent.manager';
import { type RoutingPoliciesRepository } from '../repositories/routing-policies.repository';
import { type RoutingContext } from '../types/routing.types';
import { type TurnIntentAnswer } from '../types/turn-intent.types';

const build = (classify: Mock): RoutingManager =>
  new RoutingManager(
    { findActivePolicies: vi.fn().mockResolvedValue([]) } as unknown as RoutingPoliciesRepository,
    { route: vi.fn().mockResolvedValue(null) } as unknown as OllamaRouterManager,
    {
      fetchInstalledModels: vi.fn().mockResolvedValue([]),
      getInstalledModels: vi.fn().mockResolvedValue([]),
      invalidateCache: vi.fn(),
    } as unknown as PromptBuilderManager,
    new ComplexityClassifierManager(),
    new CapabilityRouterManager(),
    new ImageDetectionManager(),
    { route: vi.fn() } as unknown as CloudRouterManager,
    {
      resolveEligibleDeployments: vi.fn().mockResolvedValue([]),
      rankDecisionByModalityFit: vi.fn((decision: unknown) => Promise.resolve(decision)),
    } as unknown as CloudRouterEligibilityManager,
    { buildPrompt: vi.fn().mockReturnValue('prompt') } as unknown as CloudRouterPromptManager,
    { resolve: vi.fn().mockResolvedValue(null) } as unknown as NamedModelRequestManager,
    { classify } as unknown as TurnIntentManager,
  );

const intent = (
  kind: TurnIntentAnswer['intent'],
  confidence = 0.9,
  fileFormat: string | null = null,
): TurnIntentAnswer => ({ intent: kind, fileFormat, confidence });

const base: RoutingContext = {
  message: 'Hello',
  threadId: 'thread-1',
  userId: 'user-1',
  userMode: RoutingMode.AUTO,
  connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
  runtimeHealth: { OLLAMA: false },
};

describe('RoutingManager - work handed to an attached app', () => {
  const asked = [
    'Draw a diagram with draw.io',
    'Generate an image of a red fox using draw.io',
    'Make a file with draw.io',
  ];

  it.each(asked)('starts no generator: %s', async (message) => {
    for (const answer of [null, intent('IMAGE_GENERATE'), intent('FILE', 0.9, 'pdf')]) {
      for (const userMode of [RoutingMode.AUTO, RoutingMode.LOW_LATENCY]) {
        const result = await build(vi.fn().mockResolvedValue(answer)).evaluateRoute({
          ...base,
          message,
          userMode,
          attachedAppTurn: true,
        });
        expect(result.selectedProvider.startsWith('IMAGE_')).toBe(false);
        expect(result.selectedProvider).not.toBe('FILE_GENERATION');
      }
    }
  });

  it('keeps an image model the user picked by hand', async () => {
    const result = await build(vi.fn().mockResolvedValue(null)).evaluateRoute({
      ...base,
      message: 'Draw a diagram with draw.io',
      userMode: RoutingMode.MANUAL_MODEL,
      forcedProvider: 'IMAGE_GEMINI',
      forcedModel: 'gemini-2.5-flash-image',
      attachedAppTurn: true,
    });
    expect(result.selectedProvider).toBe('IMAGE_GEMINI');
  });

  it('leaves a picked chat model with the turn instead of an image maker', async () => {
    const result = await build(vi.fn().mockResolvedValue(intent('IMAGE_GENERATE'))).evaluateRoute({
      ...base,
      message: 'Draw a diagram with draw.io',
      userMode: RoutingMode.MANUAL_MODEL,
      forcedProvider: 'DEEPSEEK',
      forcedModel: 'deepseek-chat',
      attachedAppTurn: true,
    });
    expect(result.selectedProvider).toBe('DEEPSEEK');
  });

  it('still draws when nothing was handed to an app', async () => {
    const result = await build(vi.fn().mockResolvedValue(intent('IMAGE_GENERATE'))).evaluateRoute({
      ...base,
      message: 'Draw a diagram',
    });
    expect(result.selectedProvider).toBe('IMAGE_GEMINI');
  });
});
