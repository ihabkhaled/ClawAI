import { describe, expect, it, type Mock, vi } from 'vitest';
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
import { TurnIntentManager } from '../managers/turn-intent.manager';
import { type RoutingPoliciesRepository } from '../repositories/routing-policies.repository';
import { type RoutingContext } from '../types/routing.types';
import { parseFileManifest } from '../utilities/file-manifest.utility';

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

const context = (message: string, extra: Partial<RoutingContext> = {}): RoutingContext => ({
  message,
  threadId: 'thread-1',
  userId: 'user-1',
  userMode: RoutingMode.AUTO,
  connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
  runtimeHealth: { OLLAMA: false },
  ...extra,
});

const manifest = parseFileManifest({ items: [{ handle: 'ATT1', name: 'photo.heic' }] });

const buildWithFallback = (fileIntentEnabled = true): RoutingManager => {
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      definition.key === 'routing.fileIntentEnabled' ? fileIntentEnabled : definition.default,
  };
  const real = new TurnIntentManager(
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    settings as never,
  );
  vi.spyOn(real, 'classify').mockResolvedValue(null);
  const manager = build(vi.fn());
  Object.assign(manager, { turnIntent: real });
  return manager;
};

describe('RoutingManager with a file manifest and no model', () => {
  it('routes a two-word request to a file job and publishes the file part', async () => {
    const result = await buildWithFallback().evaluateRoute(
      context('png please', { fileManifest: manifest }),
    );
    expect(result.selectedProvider).toBe('FILE_GENERATION');
    expect(result.reasonTags).toContain('file_intent_fallback');
    expect(result.turnIntent).toMatchObject({
      kind: 'FILE',
      fileFormat: 'png',
      source: 'HEURISTIC',
      file: { action: 'convert', sources: ['ATT1'] },
    });
  });

  it.each([
    ['email me my pdf', { items: [] }, { action: 'send_file', library: { kind: 'pdf' } }],
    ['فين ملف العقد؟', { items: [] }, { action: 'search_files', library: { name: 'عقد' } }],
    ['delete my rent file', { items: [] }, { action: 'delete_files', library: { name: 'rent' } }],
    ['email it to me', manifest, { action: 'send_file', sources: ['ATT1'] }],
  ])('starts no generator for a stored file: %s', async (message, fileManifest, file) => {
    const result = await buildWithFallback().evaluateRoute(context(message, { fileManifest }));
    expect(result.selectedProvider).not.toBe('FILE_GENERATION');
    expect(result.turnIntent).toMatchObject({ kind: 'TEXT', source: 'HEURISTIC', file });
  });

  it('answers a mention in chat, and older publishers keep the keyword path', async () => {
    const question = await buildWithFallback().evaluateRoute(
      context('how do I convert to png?', { fileManifest: manifest }),
    );
    expect(question.selectedProvider).not.toBe('FILE_GENERATION');
    const legacy = await buildWithFallback().evaluateRoute(context('generate a pdf about rome'));
    expect(legacy.selectedProvider).toBe('FILE_GENERATION');
    expect(legacy.turnIntent).not.toHaveProperty('file');
  });
});

describe('RoutingManager on the turns that carry no list of files', () => {
  const providerOf = async (message: string, extra: Partial<RoutingContext>): Promise<string> =>
    (await buildWithFallback().evaluateRoute(context(message, extra))).selectedProvider;

  it.each(['هاتها وورد', 'maak er een pdf van', '7awelha pdf', 'save that as a pdf'])(
    'reads "%s" with the same reader once an answer is there',
    async (message) => {
      const turn = { previousTurnKind: 'TEXT' } as const;
      expect(await providerOf(message, turn)).toBe('FILE_GENERATION');
    },
  );

  it.each([
    'write a python class that parses csv rows',
    'اكتب دالة بلغة بايثون تقرأ ملف csv',
    'напиши скрипт для чтения csv',
    'pdf nasıl açılır',
    'add a csv export to this script',
  ])('leaves "%s" in chat, with and without an answer before it', async (message) => {
    expect(await providerOf(message, {})).not.toBe('FILE_GENERATION');
    expect(await providerOf(message, { previousTurnKind: 'TEXT' })).not.toBe('FILE_GENERATION');
  });

  it.each(['create a README.md file for this repo', 'make a pdf report about sales', 'pdf'])(
    'never turns an agent run in AUTO into a file job: %s',
    async (message) => {
      expect(await providerOf(message, { runtimeV2: true })).not.toBe('FILE_GENERATION');
      expect(await providerOf(message, { runtimeV2: true, fileManifest: manifest })).not.toBe(
        'FILE_GENERATION',
      );
    },
  );

  it('reads file requests as before when an admin switches the reading off', async () => {
    const off = buildWithFallback(false);
    const asked = await off.evaluateRoute(
      context('generate a pdf about rome', { fileManifest: manifest }),
    );
    expect(asked.selectedProvider).toBe('FILE_GENERATION');
    expect(asked.turnIntent).not.toHaveProperty('file');
    const code = await off.evaluateRoute(
      context('write a python class that parses csv rows', { fileManifest: manifest }),
    );
    expect(code.selectedProvider).not.toBe('FILE_GENERATION');
  });
});
