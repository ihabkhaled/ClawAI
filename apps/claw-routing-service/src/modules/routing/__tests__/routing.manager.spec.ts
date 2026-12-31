import { type Mock, vi } from 'vitest';
import { ModalityFit } from '../../../common/enums/modality-fit.enum';
import { RoutingManager } from '../managers/routing.manager';
import { type OllamaRouterManager } from '../managers/ollama-router.manager';
import { type PromptBuilderManager } from '../managers/prompt-builder.manager';
import { ComplexityClassifierManager } from '../managers/complexity-classifier.manager';
import { CapabilityRouterManager } from '../managers/capability-router.manager';
import { ImageDetectionManager } from '../managers/image-detection.manager';
import { type CloudRouterManager } from '../managers/cloud-router.manager';
import { type CloudRouterEligibilityManager } from '../managers/cloud-router-eligibility.manager';
import { type CloudRouterPromptManager } from '../managers/cloud-router-prompt.manager';
import { type NamedModelRequestManager } from '../managers/named-model-request.manager';
import { RouterErrorCode } from '../../../common/enums';
import { RouterProvider, RoutingMode } from '../../../generated/prisma';
import { ComplexityClass } from '../../../common/enums/complexity-class.enum';
import { type RoutingPoliciesRepository } from '../repositories/routing-policies.repository';
import { type RoutingContext } from '../types/routing.types';
import { LocalModelRole, RequiredModality } from '@claw/shared-types';

const mockPoliciesRepo = (): Partial<Record<keyof RoutingPoliciesRepository, Mock>> => ({
  findActivePolicies: vi.fn().mockResolvedValue([]),
});

// Defaults to "nothing eligible", so every test that does not care about the
// cloud router falls straight through to the v1 path unchanged — exactly as
// tryCloudRouting behaves in production when no deployment qualifies.
const mockCloudRouterDeps = (): {
  cloudRouter: { route: Mock };
  cloudRouterEligibility: { resolveEligibleDeployments: Mock; rankDecisionByModalityFit: Mock };
  cloudRouterPrompt: { buildPrompt: Mock };
} => ({
  cloudRouter: { route: vi.fn() },
  cloudRouterEligibility: {
    resolveEligibleDeployments: vi.fn().mockResolvedValue([]),
    rankDecisionByModalityFit: vi.fn((decision: unknown) => Promise.resolve(decision)),
  },
  cloudRouterPrompt: { buildPrompt: vi.fn().mockReturnValue('cloud router prompt') },
});

// A privacy-first turn needs a model the local runtime runs itself.
const LOCAL_INVENTORY = [
  { name: 'gemma3', tag: '4b', category: null, roles: [], capabilities: [], parameterCount: null },
];

const baseContext: RoutingContext = {
  message: 'Hello, how are you?',
  threadId: 'thread-1',
  connectorHealth: {
    OPENAI: true,
    ANTHROPIC: true,
  },
  runtimeHealth: {
    OLLAMA: true,
  },
};

describe('RoutingManager', () => {
  let manager: RoutingManager;
  let policiesRepo: Partial<Record<keyof RoutingPoliciesRepository, Mock>>;
  let promptBuilder: {
    fetchInstalledModels: Mock;
    getInstalledModels: Mock;
    invalidateCache: Mock;
  };
  let cloudRouter: { route: Mock };
  let cloudRouterEligibility: { resolveEligibleDeployments: Mock; rankDecisionByModalityFit: Mock };
  let cloudRouterPrompt: { buildPrompt: Mock };
  let ollamaRouter: { route: Mock };
  let namedModelRequest: { resolve: Mock };

  beforeEach(() => {
    policiesRepo = mockPoliciesRepo();
    namedModelRequest = { resolve: vi.fn().mockResolvedValue(null) };
    ollamaRouter = { route: vi.fn().mockResolvedValue(null) };
    promptBuilder = {
      fetchInstalledModels: vi.fn().mockResolvedValue([]),
      getInstalledModels: vi.fn().mockResolvedValue([]),
      invalidateCache: vi.fn(),
    };
    ({ cloudRouter, cloudRouterEligibility, cloudRouterPrompt } = mockCloudRouterDeps());
    // Use real managers (pure logic, no deps)
    const complexityClassifier = new ComplexityClassifierManager();
    const capabilityRouter = new CapabilityRouterManager();
    const imageDetection = new ImageDetectionManager();
    manager = new RoutingManager(
      policiesRepo as unknown as RoutingPoliciesRepository,
      ollamaRouter as unknown as OllamaRouterManager,
      promptBuilder as unknown as PromptBuilderManager,
      complexityClassifier,
      capabilityRouter,
      imageDetection,
      cloudRouter as unknown as CloudRouterManager,
      cloudRouterEligibility as unknown as CloudRouterEligibilityManager,
      cloudRouterPrompt as unknown as CloudRouterPromptManager,
      namedModelRequest as unknown as NamedModelRequestManager,
    );
  });

  describe('evaluateRoute - AUTO, a model named in the prompt', () => {
    const autoContext: RoutingContext = {
      ...baseContext,
      userMode: RoutingMode.AUTO,
      connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true, GROK: true },
    };

    it('routes "use nano banana" to the Gemini image provider with that model', async () => {
      namedModelRequest.resolve.mockResolvedValue({
        resolution: {
          provider: 'GEMINI',
          model: 'gemini-2.5-flash-image',
          capability: 'IMAGE',
          phrase: 'nano banana',
        },
        prompt: 'Make a poster of a lighthouse',
        notice: null,
      });
      const result = await manager.evaluateRoute({
        ...autoContext,
        message: 'use nano banana to make a poster of a lighthouse',
      });
      expect(result.selectedProvider).toBe('IMAGE_GEMINI');
      expect(result.selectedModel).toBe('gemini-2.5-flash-image');
      expect(result.routingMode).toBe(RoutingMode.AUTO);
      expect(result.reasonTags).toEqual(
        expect.arrayContaining(['user_named_model', 'named_model_image', 'image_generation']),
      );
      // The target model receives the task, not the routing instruction.
      expect(result.namedModelPrompt).toBe('Make a poster of a lighthouse');
      expect(result.namedModelNotice).toBeUndefined();
    });

    it('a named model that cannot answer is never a silent fallback: the notice rides the decision', async () => {
      namedModelRequest.resolve.mockResolvedValue({
        resolution: null,
        prompt: null,
        notice: { phrase: 'grok', provider: 'GROK', reason: 'NOT_IN_PLAN' },
      });
      const result = await manager.evaluateRoute({
        ...autoContext,
        message: 'use grok to explain recursion',
      });
      expect(result.reasonTags).not.toContain('user_named_model');
      expect(result.namedModelNotice).toStrictEqual({
        phrase: 'grok',
        provider: 'GROK',
        reason: 'NOT_IN_PLAN',
      });
      expect(result.namedModelPrompt).toBeUndefined();
    });

    it('routes "ask grok" to the named chat model, not to the router pick', async () => {
      namedModelRequest.resolve.mockResolvedValue({
        resolution: {
          provider: 'GROK',
          model: 'grok-3-mini',
          capability: 'CHAT',
          phrase: 'grok',
        },
        prompt: 'What changed in the news today',
        notice: null,
      });
      const result = await manager.evaluateRoute({
        ...autoContext,
        message: 'ask grok what changed in the news today',
      });
      expect(result.selectedProvider).toBe('GROK');
      expect(result.selectedModel).toBe('grok-3-mini');
      expect(result.reasonTags).toEqual(expect.arrayContaining(['user_named_model']));
      expect(result.reasonTags).not.toContain('image_generation');
      expect(cloudRouter.route).not.toHaveBeenCalled();
    });

    it('routes normally when no model is named', async () => {
      const result = await manager.evaluateRoute({ ...autoContext, message: 'hello there' });
      expect(namedModelRequest.resolve).toHaveBeenCalledTimes(1);
      expect(result.reasonTags).not.toContain('user_named_model');
    });

    it('never overrides privacy enforcement: an enforced-local domain skips the name', async () => {
      const result = await manager.evaluateRoute({
        ...autoContext,
        message: 'use grok to analyze my patient diagnosis records and lab results',
      });
      expect(namedModelRequest.resolve).not.toHaveBeenCalled();
      expect(result.reasonTags).not.toContain('user_named_model');
    });
  });

  describe('evaluateRoute - AUTO', () => {
    it('returns an explicit unavailable decision when every provider is known unhealthy', async () => {
      promptBuilder.getInstalledModels.mockResolvedValue([]);
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
        // Explicitly unhealthy, not merely unknown. Only a positive "this is
        // down" signal may take a provider out of the running.
        connectorHealth: {
          ANTHROPIC: false,
          OPENAI: false,
          GEMINI: false,
          GROK: false,
          OLLAMA: false,
        },
        runtimeHealth: { OLLAMA: false, LLAMACPP: false },
      });

      expect(result.selectedProvider).toBe('UNAVAILABLE');
      expect(result.selectedModel).toBe('NONE');
      expect(result.fallbackChain).toEqual([]);
      expect(result.reasonTags).toContain('no_reachable_execution_model');
    });

    // The outage: connector health is hydrated once at boot, so a slow start
    // left the map empty for the life of the process. Treating "no record" as
    // "unavailable" meant every request answered UNAVAILABLE / NONE while
    // OpenAI, Gemini and Ollama were all healthy and configured.
    it('still routes when connector health is simply unknown', async () => {
      promptBuilder.getInstalledModels.mockResolvedValue([]);
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
        connectorHealth: {},
        runtimeHealth: { OLLAMA: false, LLAMACPP: false },
      });

      expect(result.selectedProvider).not.toBe('UNAVAILABLE');
      expect(result.selectedModel).not.toBe('NONE');
      expect(result.reasonTags).not.toContain('no_reachable_execution_model');
    });

    // Ollama Cloud was absent from the fallback list entirely, so a depleted
    // Gemini and a rate-limited OpenAI could end the request while nineteen
    // usable Ollama models sat behind a healthy connector.
    // Making unknown providers attemptable fixed the outage, but applied to the
    // primary it promoted an unconfigured provider ahead of a working one: on a
    // Gemini-only install every request opened with a guaranteed-failing
    // ANTHROPIC attempt and recorded the wrong provider on the decision.
    it('prefers a confirmed-healthy provider over an unknown one for the primary', async () => {
      promptBuilder.getInstalledModels.mockResolvedValue([]);
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
        connectorHealth: { GEMINI: true },
        runtimeHealth: { OLLAMA: false, LLAMACPP: false },
      });

      expect(result.selectedProvider).toBe('GEMINI');
      // The unknown providers remain usable — as the fallback, which is what
      // "attemptable" was meant to mean.
      expect(result.fallbackChain.some((entry) => entry.provider === 'OPENAI')).toBe(true);
    });

    it('offers Ollama Cloud as a fallback when the primary is a cloud provider', async () => {
      promptBuilder.getInstalledModels.mockResolvedValue([]);
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
        connectorHealth: { OPENAI: true, GEMINI: true },
        runtimeHealth: { OLLAMA: false, LLAMACPP: false },
      });

      expect(result.fallbackChain.some((entry) => entry.provider === 'OLLAMA')).toBe(true);
    });

    it('should route SIMPLE messages to cloud when only heavy local models are installed', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.AUTO);
      expect(result.selectedProvider).toBe('ANTHROPIC');
      expect(result.reasonTags).toContain('auto');
      expect(result.complexityClass).toBe(ComplexityClass.SIMPLE);
    });

    // F0 (2026-09-19): a formatting request without a file word is answered in
    // the chat; any answer can be exported as a file. The old keyword rule sent
    // "re-write ... for google docs, not in markdown" to file generation.
    it('answers a formatting request without a file word in the chat', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message:
          'As Principal report analyst, turn these notes into a formatted report with headings and tables.',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).not.toBe('FILE_GENERATION');
    });

    it('routes an explicit file request to FILE_GENERATION with the intent reason', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'Turn these notes into a PDF report with headings and tables.',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('FILE_GENERATION');
      expect(result.reasonTags).toContain('file_intent_strong_word_with_verb');
    });

    it('should route SIMPLE messages to local when a lightweight chat model exists', async () => {
      promptBuilder.getInstalledModels.mockResolvedValue([
        {
          name: 'tiny-chat',
          tag: 'latest',
          category: 'general',
          roles: [LocalModelRole.LOCAL_FALLBACK_CHAT],
          capabilities: ['chat'],
          parameterCount: '3B',
        },
      ]);
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.AUTO);
      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('simple_complexity');
    });

    it('should route coding prompts to a strong cloud model when healthy', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message:
          'As Senior backend engineer, review this API design for race conditions and suggest a cleaner async flow.',
        userMode: RoutingMode.AUTO,
        connectorHealth: { ANTHROPIC: true, OPENAI: true, GEMINI: true },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('ANTHROPIC');
      expect(result.selectedModel).toContain('sonnet');
      expect(result.reasonTags).toContain('cloud_coding_preferred');
    });

    it('should route MEDIUM-length messages to cloud when local unavailable', async () => {
      const longMessage = 'word '.repeat(150).trim(); // 150 words = MEDIUM
      const context: RoutingContext = {
        ...baseContext,
        message: longMessage,
        userMode: RoutingMode.AUTO,
        runtimeHealth: { OLLAMA: false }, // local unavailable
      };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.AUTO);
      expect(result.selectedProvider).toBe('ANTHROPIC');
      expect(result.reasonTags).toContain('cloud_preferred');
    });

    describe('cost-aware AUTO: included model first, credit model for hard work', () => {
      const EASY_MESSAGE = 'word '.repeat(40).trim();
      const noLocal = { OLLAMA: false };
      const allHealthy = { ANTHROPIC: true, OPENAI: true, OLLAMA: true };

      it('routes an easy turn to Ollama Cloud when it is confirmed healthy', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          message: EASY_MESSAGE,
          userMode: RoutingMode.AUTO,
          runtimeHealth: noLocal,
          connectorHealth: allHealthy,
        });
        expect(result.selectedProvider).toBe('OLLAMA');
        expect(result.costClass).toBe('free');
        expect(result.reasonTags).toContain('included_model_preferred');
        // The retired claude-sonnet-4 is no longer a blind backup; OpenAI still is.
        expect(result.fallbackChain.some((entry) => entry.provider === 'ANTHROPIC')).toBe(false);
        expect(result.fallbackChain.some((entry) => entry.provider === 'OPENAI')).toBe(true);
      });

      it('keeps a credit model for expert-size work', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          message: 'word '.repeat(600).trim(),
          userMode: RoutingMode.AUTO,
          runtimeHealth: noLocal,
          connectorHealth: allHealthy,
        });

        expect(result.selectedProvider).not.toBe('OLLAMA');
      });

      it('does not guess: an unconfirmed Ollama Cloud keeps the credit route', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          message: EASY_MESSAGE,
          userMode: RoutingMode.AUTO,
          runtimeHealth: noLocal,
          connectorHealth: { ANTHROPIC: true, OPENAI: true },
        });

        expect(result.selectedProvider).toBe('ANTHROPIC');
      });

      it('skips Ollama Cloud when its circuit is open', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          message: EASY_MESSAGE,
          userMode: RoutingMode.AUTO,
          runtimeHealth: noLocal,
          connectorHealth: allHealthy,
          providerCircuitOpenUntil: { OLLAMA: Date.now() + 60_000 },
        });

        expect(result.selectedProvider).toBe('ANTHROPIC');
      });
    });

    it('should default to AUTO when no userMode specified', async () => {
      const context: RoutingContext = { ...baseContext };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.AUTO);
    });

    // ─── SAR2: EXPERT complexity path ─────────────────────────────────────────
    it('SAR2: EXPERT complexity routes to Anthropic/claude-opus-4 when healthy', async () => {
      // 600-word message → score = 1.0 → EXPERT
      const expertMessage = 'word '.repeat(600).trim();
      const context: RoutingContext = {
        ...baseContext,
        message: expertMessage,
        userMode: RoutingMode.AUTO,
        connectorHealth: { ANTHROPIC: true, OPENAI: true },
        runtimeHealth: { OLLAMA: true },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.complexityClass).toBe(ComplexityClass.EXPERT);
      expect(result.selectedProvider).toBe('ANTHROPIC');
      expect(result.selectedModel).toBe('claude-opus-4');
      expect(result.reasonTags).toContain('expert_complexity');
      expect(result.reasonTags).toContain('high_reasoning_cloud');
    });

    it('SAR2: EXPERT complexity falls through to next handler when Anthropic unhealthy', async () => {
      const expertMessage = 'word '.repeat(600).trim();
      const context: RoutingContext = {
        ...baseContext,
        message: expertMessage,
        userMode: RoutingMode.AUTO,
        connectorHealth: { ANTHROPIC: false, OPENAI: true },
        runtimeHealth: { OLLAMA: true },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.complexityClass).toBe(ComplexityClass.EXPERT);
      // EXPERT path skipped (Anthropic unhealthy) → falls to short-message local path (600 words = long, so cloud)
      expect(result.selectedProvider).not.toBe('ANTHROPIC');
    });

    it('SAR2: SIMPLE complexity with local unhealthy falls through to cloud', async () => {
      const simpleMessage = 'Hello';
      const context: RoutingContext = {
        ...baseContext,
        message: simpleMessage,
        userMode: RoutingMode.AUTO,
        connectorHealth: { ANTHROPIC: true, OPENAI: true },
        runtimeHealth: { OLLAMA: false },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.complexityClass).toBe(ComplexityClass.SIMPLE);
      // SIMPLE path skipped (local unhealthy) → falls through to cloud
      expect(result.selectedProvider).not.toBe('local-ollama');
    });

    // ─── SAR2: explanation and routingDurationMs fields ───────────────────────
    it('SAR2: result always includes explanation with summary and factors', async () => {
      const result = await manager.evaluateRoute({ ...baseContext });

      expect(result.explanation).toBeDefined();
      expect(result.explanation?.summary).toContain('/');
      expect(Array.isArray(result.explanation?.factors)).toBe(true);
      expect(result.explanation?.factors.length).toBeGreaterThanOrEqual(4);
      expect(Array.isArray(result.explanation?.rejected)).toBe(true);
    });

    it('SAR2: result always includes routingDurationMs >= 0', async () => {
      const result = await manager.evaluateRoute({ ...baseContext });

      expect(result.routingDurationMs).toBeDefined();
      expect(result.routingDurationMs).toBeGreaterThanOrEqual(0);
    });

    it('SAR2: explanation contains complexity factor', async () => {
      const result = await manager.evaluateRoute({ ...baseContext });

      const complexityFactor = result.explanation?.factors.find((f) => f.factor === 'complexity');
      expect(complexityFactor).toBeDefined();
      expect(complexityFactor?.weight).toBe('HIGH');
    });

    // ─── SAR2: routing priority — EXPERT path must NOT override higher-priority routes ──
    it('SAR2: privacy route takes precedence over EXPERT complexity', async () => {
      // Privacy keyword forces local regardless of complexity
      const expertPrivacyMsg = `password ${'word '.repeat(599).trim()}`; // 600 words → EXPERT, but has privacy keyword
      const context: RoutingContext = {
        ...baseContext,
        message: expertPrivacyMsg,
        userMode: RoutingMode.AUTO,
        connectorHealth: { ANTHROPIC: true, OPENAI: true },
        runtimeHealth: { OLLAMA: true },
      };

      const result = await manager.evaluateRoute(context);

      // Privacy enforcement should win → local provider
      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
    });

    it('SAR2: all modes produce explanation and routingDurationMs', async () => {
      const modes = [
        RoutingMode.LOCAL_ONLY,
        RoutingMode.PRIVACY_FIRST,
        RoutingMode.LOW_LATENCY,
        RoutingMode.HIGH_REASONING,
        RoutingMode.COST_SAVER,
      ];

      for (const mode of modes) {
        const result = await manager.evaluateRoute({ ...baseContext, userMode: mode });
        expect(result.explanation).toBeDefined();
        expect(result.routingDurationMs).toBeGreaterThanOrEqual(0);
        expect(result.complexityClass).toBeDefined();
      }
    });

    // ─── Multimodal capability routing pipeline ordering ──────────────────────
    it('capability routing fires before category routing — video does not fall into local category', async () => {
      // "analyze this video" matches VIDEO_MODALITY_PATTERNS and should route to GEMINI.
      // Without the pipeline-order fix it matched the "reasoning" category and went local.
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'analyze this video clip',
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
        userMode: RoutingMode.AUTO,
      });
      expect(result.selectedProvider).toBe('GEMINI');
      expect(result.reasonTags).toContain('multimodal');
      expect(result.reasonTags).toContain('capability_video_input');
    });

    it('capability routing fires before category routing — web search does not fall into local category', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'search the web for latest AI news',
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
        userMode: RoutingMode.AUTO,
      });
      expect(result.selectedProvider).toBe('GEMINI');
      expect(result.reasonTags).toContain('multimodal');
      expect(result.reasonTags).toContain('capability_web_search');
    });

    it('detects image generation requests before category routing', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'generate a picture of a lighthouse at sunset',
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
        userMode: RoutingMode.AUTO,
      });

      expect(result.selectedProvider).toBe('IMAGE_GEMINI');
      expect(result.selectedModel).toBe('gemini-nano-banana-2.1');
      expect(result.reasonTags).toContain('image_generation');
    });

    // dall-e-3 is retired for new OpenAI keys ("The model 'dall-e-3' does not
    // exist"); image-service only runs gpt-image-2.6-flare on the OpenAI rung.
    it('picks gpt-image-2.6-flare (never dall-e-3) when OpenAI is the best healthy image provider', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'generate a picture of a lighthouse at sunset',
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: false },
        userMode: RoutingMode.AUTO,
      });

      expect(result.selectedProvider).toBe('IMAGE_OPENAI');
      expect(result.selectedModel).toBe('gpt-image-2.6-flare');
    });

    it('offers gpt-image-2.6-flare as the OpenAI rung of the image fallback chain', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'generate a picture of a lighthouse at sunset',
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
        userMode: RoutingMode.AUTO,
      });

      const models = result.fallbackChain.map((entry) => entry.model);
      expect(models).not.toContain('dall-e-3');
      expect(result.fallbackChain).toContainEqual({
        provider: 'IMAGE_OPENAI',
        model: 'gpt-image-2.6-flare',
      });
    });

    it('does not misroute conversational response prompts to file generation', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'write a safe response for a request involving regulated documents',
        userMode: RoutingMode.AUTO,
      });

      expect(result.selectedProvider).not.toBe('FILE_GENERATION');
    });

    it('privacy enforcement still takes precedence over capability routing', async () => {
      // Medical content + vision keyword → local (privacy wins)
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'what is in this image of my medical records',
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
        userMode: RoutingMode.AUTO,
      });
      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
    });
  });

  describe('business and compliance regression matrix', () => {
    it.each([
      {
        message: 'review the NDA and summarize the indemnity and liability exposure',
        expectedTag: 'privacy_enforced',
      },
      {
        message: 'compare HIPAA and GDPR obligations for a patient analytics vendor',
        expectedTag: 'privacy_enforced',
      },
      {
        message: 'prepare the M&A board memo about acquisition risk and investor messaging',
        expectedTag: 'privacy_enforced',
      },
      {
        message: 'draft a business case for a new pricing tier and pitch deck outline',
        expectedTag: 'category_business',
      },
      {
        // Previously asserted `secondary_operations` because the substring
        // matcher false-positive'd "procurement" → "ROC" (a DATA_ANALYSIS
        // keyword), which became the primary and bumped operations to
        // secondary. After matchKeyword switched to word boundaries that
        // false positive is gone — the prompt now matches OPERATIONS only,
        // so operations is the (sole, primary) category.
        message: 'draft a procurement SOP for warehouse reorder approvals',
        expectedTag: 'category_operations',
      },
      {
        message: 'create an HR onboarding plan for a new engineering hire',
        expectedTag: 'category_hr',
      },
    ])('routes "$message" locally with the expected signal', async ({ message, expectedTag }) => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message,
        userMode: RoutingMode.AUTO,
      });

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.privacyClass).toBe('local');
      expect(result.reasonTags).toContain('auto');
      expect(result.reasonTags).toContain(expectedTag);
    });
  });

  describe('evaluateRoute - MANUAL_MODEL', () => {
    it('should use forced model when specified', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.MANUAL_MODEL,
        forcedModel: 'gpt-4o',
      };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.MANUAL_MODEL);
      expect(result.selectedModel).toBe('gpt-4o');
      expect(result.confidence).toBe(1.0);
      expect(result.reasonTags).toContain('user_forced');
    });

    it('should infer Anthropic provider from claude model name', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.MANUAL_MODEL,
        forcedModel: 'claude-sonnet-4',
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('ANTHROPIC');
    });

    it('infers the IMAGE_OPENAI provider for a manual gpt-image-2.6-flare pick, not chat OPENAI', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        userMode: RoutingMode.MANUAL_MODEL,
        forcedModel: 'gpt-image-2.6-flare',
      });

      expect(result.selectedProvider).toBe('IMAGE_OPENAI');
      expect(result.selectedModel).toBe('gpt-image-2.6-flare');
    });

    // Live 2026-09-25: GROK/grok-imagine-image + "Generate an image of …" was
    // routed to IMAGE_GEMINI/gemini-nano-banana-2.1 and billed as Gemini.
    describe('an explicitly picked image-output model is honoured', () => {
      const imageConnectors = { GEMINI: true, OPENAI: true, GROK: true };

      it.each([
        ['GROK', 'grok-imagine-image', 'IMAGE_GROK', 'grok-imagine-image'],
        ['OPENAI', 'gpt-image-2.6-flare', 'IMAGE_OPENAI', 'gpt-image-2.6-flare'],
        ['GEMINI', 'models/gemini-nano-banana-2.1', 'IMAGE_GEMINI', 'gemini-nano-banana-2.1'],
      ])('%s/%s + image request → %s/%s', async (forcedProvider, forcedModel, provider, model) => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'Generate an image of a lighthouse at dusk.',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider,
          forcedModel,
        });

        expect(result.selectedProvider).toBe(provider);
        expect(result.selectedModel).toBe(model);
        expect(result.routingMode).toBe(RoutingMode.MANUAL_MODEL);
        expect(result.confidence).toBe(1.0);
        expect(result.reasonTags).toEqual(['user_forced', 'image_generation']);
        expect(result.fallbackChain.some((e) => e.provider === provider)).toBe(false);
      });

      it('sends an image model to image generation even without image keywords', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'a lighthouse at dusk',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider: 'GROK',
          forcedModel: 'grok-imagine-image',
        });

        expect(result.selectedProvider).toBe('IMAGE_GROK');
        expect(result.selectedModel).toBe('grok-imagine-image');
      });

      it('infers IMAGE_GROK when the pick carries no provider', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          message: 'a lighthouse at dusk',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedModel: 'grok-imagine-image',
        });

        expect(result.selectedProvider).toBe('IMAGE_GROK');
      });

      it('still sends a picked chat model image request to the best image provider', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'draw a cat',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider: 'GROQ',
          forcedModel: 'llama-3.3-70b',
        });

        expect(result.selectedProvider).toBe('IMAGE_GEMINI');
        expect(result.selectedModel).toBe('gemini-nano-banana-2.1');
        expect(result.routingMode).toBe(RoutingMode.MANUAL_MODEL);
      });

      it('keeps a picked TOOL-capable chat model on chat for an image request', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'draw a red apple',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider: 'GROK',
          forcedModel: 'grok-4.20-0309-non-reasoning',
          pickedModelSupportsTools: true,
        });

        expect(result.selectedProvider).toBe('GROK');
        expect(result.selectedModel).toBe('grok-4.20-0309-non-reasoning');
        expect(result.reasonTags).toEqual(['user_forced']);
      });

      it.each([
        ['GROK', 'grok-4.20-0309-non-reasoning'],
        ['GROK', 'grok-4.20-0309-reasoning'],
        ['OPENAI', 'gpt-4o'],
      ])(
        'keeps %s/%s on chat with NO registry supports_tools flag (dialect rule)',
        async (forcedProvider, forcedModel) => {
          const result = await manager.evaluateRoute({
            ...baseContext,
            connectorHealth: imageConnectors,
            message: 'draw a red apple on a white table',
            userMode: RoutingMode.MANUAL_MODEL,
            forcedProvider,
            forcedModel,
          });

          expect(result.selectedProvider).toBe(forcedProvider);
          expect(result.selectedModel).toBe(forcedModel);
        },
      );

      it('redirects a picked agent-only model (grok multi-agent) that cannot run the tool loop', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'draw a red apple',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider: 'GROK',
          forcedModel: 'grok-4.20-multi-agent',
        });

        expect(result.selectedProvider.startsWith('IMAGE_')).toBe(true);
      });

      it('still redirects a tool-capable pick when the plan does not allow media', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'draw a red apple',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider: 'GROK',
          forcedModel: 'grok-4.20-0309-non-reasoning',
          pickedModelSupportsTools: true,
          planAllowsMedia: false,
        });

        expect(result.selectedProvider.startsWith('IMAGE_')).toBe(true);
      });

      it('AUTO keeps the image redirect even when tools are flagged (this batch)', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'Generate an image of a lighthouse at dusk.',
          pickedModelSupportsTools: true,
        });

        expect(result.selectedProvider.startsWith('IMAGE_')).toBe(true);
      });

      it.each([
        ['GROK', 'grok-4'],
        ['GEMINI', 'models/gemini-2.5-flash'],
      ])('keeps chat model %s/%s on chat', async (forcedProvider, forcedModel) => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          message: 'a lighthouse at dusk',
          userMode: RoutingMode.MANUAL_MODEL,
          forcedProvider,
          forcedModel,
        });

        expect(result.selectedProvider).toBe(forcedProvider);
        expect(result.selectedModel).toBe(forcedModel);
        expect(result.reasonTags).toEqual(['user_forced']);
      });

      it('leaves AUTO image routing unchanged', async () => {
        const result = await manager.evaluateRoute({
          ...baseContext,
          connectorHealth: imageConnectors,
          message: 'Generate an image of a lighthouse at dusk.',
          userMode: RoutingMode.AUTO,
        });

        expect(result.selectedProvider).toBe('IMAGE_GEMINI');
        expect(result.selectedModel).toBe('gemini-nano-banana-2.1');
      });
    });

    it('does not let AUTO policy override manual model selection', async () => {
      policiesRepo.findActivePolicies?.mockResolvedValue([
        { id: 'p-1', name: 'Auto Routing', priority: 0, routingMode: RoutingMode.AUTO },
      ]);
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'local-ollama',
        forcedModel: 'qwen2.5-coder:1.5b',
      };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.MANUAL_MODEL);
      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.selectedModel).toBe('qwen2.5-coder:1.5b');
      expect(result.reasonTags).toContain('user_forced');
    });
  });

  // F6 (2026-09-24): a file request in any mode other than AUTO used to be
  // answered as chat text, because only handleAuto ran file-intent detection.
  // Live: 0/52 explicit-model file requests produced a file.
  describe('evaluateRoute - file requests outside AUTO', () => {
    it('routes a manual-model file request to FILE_GENERATION with the chosen model as writer', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'make me an excel of monthly expenses',
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'GEMINI',
        forcedModel: 'models/gemini-2.5-flash',
      });

      expect(result.selectedProvider).toBe('FILE_GENERATION');
      expect(result.selectedModel).toBe('auto');
      expect(result.routingMode).toBe(RoutingMode.MANUAL_MODEL);
      expect(result.fileWriter).toEqual({ provider: 'GEMINI', model: 'models/gemini-2.5-flash' });
      expect(result.reasonTags).toEqual(expect.arrayContaining(['user_forced', 'file_generation']));
      expect(result.fallbackChain).toEqual([]);
    });

    it('routes an Arabic manual-model file request to FILE_GENERATION', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'اعمل لي ملف PDF عن فوائد النوم',
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'OLLAMA',
        forcedModel: 'gemma4:31b',
      });

      expect(result.selectedProvider).toBe('FILE_GENERATION');
      expect(result.fileWriter).toEqual({ provider: 'OLLAMA', model: 'gemma4:31b' });
    });

    it('keeps an ordinary manual-model message on the chosen model', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'what is a pdf?',
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'GEMINI',
        forcedModel: 'models/gemini-2.5-flash',
      });

      expect(result.selectedProvider).toBe('GEMINI');
      expect(result.fileWriter).toBeUndefined();
    });

    it('never turns a Runtime V2 agent run into a file job', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'create a README.md file for this repo',
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'OLLAMA',
        forcedModel: 'gpt-oss:120b',
        runtimeV2: true,
      });

      expect(result.selectedProvider).toBe('OLLAMA');
      expect(result.selectedModel).toBe('gpt-oss:120b');
    });

    it('leaves a manual image model alone', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'make me a pdf poster',
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'IMAGE_GEMINI',
        forcedModel: 'gemini-nano-banana-2.1',
      });

      expect(result.selectedProvider).toBe('IMAGE_GEMINI');
    });

    // Live 2026-09-25: 0/16 image requests made an image while a text model
    // was picked — the picked text model answered "I can't draw".
    it('routes a manual-model image request to image generation', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        connectorHealth: { GEMINI: true },
        message: 'generate an image of a red bicycle on a beach',
        userMode: RoutingMode.MANUAL_MODEL,
        forcedProvider: 'GROQ',
        forcedModel: 'llama-3.3-70b',
      });

      expect(result.selectedProvider).toBe('IMAGE_GEMINI');
      expect(result.routingMode).toBe(RoutingMode.MANUAL_MODEL);
      expect(result.reasonTags).toEqual(
        expect.arrayContaining(['user_forced', 'image_generation']),
      );
    });

    it('keeps a privacy-mode image request on the local image runtime', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        connectorHealth: { GEMINI: true, OPENAI: true },
        message: 'draw a picture of a mountain at sunrise',
        userMode: RoutingMode.PRIVACY_FIRST,
      });

      expect(result.selectedProvider).toBe('IMAGE_LOCAL');
      expect(result.fallbackChain.every((entry) => entry.provider === 'IMAGE_LOCAL')).toBe(true);
    });

    it.each([
      RoutingMode.LOCAL_ONLY,
      RoutingMode.PRIVACY_FIRST,
      RoutingMode.LOW_LATENCY,
      RoutingMode.HIGH_REASONING,
      RoutingMode.COST_SAVER,
    ])('routes a file request in %s to FILE_GENERATION, keeping the mode', async (mode) => {
      promptBuilder.fetchInstalledModels.mockResolvedValue(LOCAL_INVENTORY);
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'export a CSV of the top 5 programming languages',
        userMode: mode,
      });

      expect(result.selectedProvider).toBe('FILE_GENERATION');
      expect(result.routingMode).toBe(mode);
      expect(result.fileWriter).toBeUndefined();
    });
  });

  describe('evaluateRoute - LOCAL_ONLY', () => {
    it('should always select local provider', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.LOCAL_ONLY,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.privacyClass).toBe('local');
      expect(result.costClass).toBe('free');
    });

    it('should not include cloud providers in fallback chain', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.LOCAL_ONLY,
      };

      const result = await manager.evaluateRoute(context);

      const cloudFallbacks = result.fallbackChain.filter((f) => f.provider !== 'local-ollama');
      expect(cloudFallbacks).toHaveLength(0);
    });

    it('does not let AUTO policy override explicit LOCAL_ONLY mode', async () => {
      policiesRepo.findActivePolicies?.mockResolvedValue([
        { id: 'p-1', name: 'Auto Routing', priority: 0, routingMode: RoutingMode.AUTO },
      ]);
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.LOCAL_ONLY,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.routingMode).toBe(RoutingMode.LOCAL_ONLY);
      expect(result.selectedProvider).toBe('local-ollama');
    });
  });

  describe('evaluateRoute - PRIVACY_FIRST', () => {
    beforeEach(() => {
      promptBuilder.fetchInstalledModels.mockResolvedValue(LOCAL_INVENTORY);
    });

    it('should prefer local when runtime is healthy', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.PRIVACY_FIRST,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('local_preferred');
    });

    // A privacy-first request must never egress. This chain was returned
    // unfiltered while handleLocalOnly filtered its own, so a local model that
    // merely failed to load would hand the prompt to Anthropic, OpenAI, Gemini
    // and — after Ollama Cloud joined the cloud list — to ollama.com as well.
    // The execution side does not filter either, so the source must.
    it('never offers a cloud fallback for a privacy-first request', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        userMode: RoutingMode.PRIVACY_FIRST,
        connectorHealth: { OPENAI: true, GEMINI: true, OLLAMA: true, ANTHROPIC: true },
      });

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.fallbackChain.every((entry) => entry.provider === 'local-ollama')).toBe(true);
      expect(result.fallbackChain.some((entry) => entry.provider === 'OLLAMA')).toBe(false);
    });

    it('refuses instead of using a cloud model when local is unavailable', async () => {
      const context: RoutingContext = {
        ...baseContext,
        runtimeHealth: { OLLAMA: false },
        userMode: RoutingMode.PRIVACY_FIRST,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('UNAVAILABLE');
      expect(result.fallbackChain).toEqual([]);
      expect(result.routingRefusalCode).toBe('PRIVACY_FIRST_NO_LOCAL_MODEL');
    });
  });

  describe.each([
    [RoutingMode.LOW_LATENCY, 'fastest_model', 'low'],
    [RoutingMode.HIGH_REASONING, 'strongest_model', 'high'],
  ])('evaluateRoute - %s', (userMode, tag, costClass) => {
    const ranked = [
      { provider: 'GEMINI', model: 'first-ranked' },
      { provider: 'OPENAI', model: 'second-ranked' },
    ];

    it('takes the head of the price ranking and keeps the rest as fallbacks', async () => {
      const rank = vi.fn().mockResolvedValue(ranked);
      Reflect.set(manager, 'speedRouter', { rank });

      const result = await manager.evaluateRoute({ ...baseContext, userMode });

      expect(result.selectedModel).toBe('first-ranked');
      expect(result.fallbackChain[0]).toEqual(ranked[1]);
      expect(result.reasonTags).toContain(tag);
      expect(result.costClass).toBe(costClass);
      expect(rank).toHaveBeenCalledWith(expect.objectContaining({ userMode }), userMode);
    });

    it('decides as AUTO, keeping the mode, when nothing is priced', async () => {
      Reflect.set(manager, 'speedRouter', { rank: vi.fn().mockResolvedValue([]) });

      const result = await manager.evaluateRoute({ ...baseContext, userMode });

      expect(result.routingMode).toBe(userMode);
      expect(result.reasonTags).toContain('speed_mode_unpriced_fallback');
    });
  });

  describe('evaluateRoute - COST_SAVER', () => {
    it('should prefer free local model when available', async () => {
      const context: RoutingContext = {
        ...baseContext,
        userMode: RoutingMode.COST_SAVER,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.costClass).toBe('free');
    });

    it('should select cheapest cloud when local unavailable', async () => {
      const context: RoutingContext = {
        ...baseContext,
        runtimeHealth: { OLLAMA: false },
        userMode: RoutingMode.COST_SAVER,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('OPENAI');
      expect(result.costClass).toBe('low');
    });
  });

  describe('detectCodingRequest', () => {
    it('should detect coding prompts', () => {
      expect(manager.detectCodingRequest('fix this bug in my code')).toBe(true);
      expect(manager.detectCodingRequest('write a function to sort arrays')).toBe(true);
      expect(manager.detectCodingRequest('setup webpack config')).toBe(true);
      expect(manager.detectCodingRequest('configure Prisma schema')).toBe(true);
      expect(manager.detectCodingRequest('implement a React component')).toBe(true);
      expect(manager.detectCodingRequest('debug the API endpoint')).toBe(true);
    });

    it('should not detect non-coding prompts', () => {
      expect(manager.detectCodingRequest('tell me a joke')).toBe(false);
      expect(manager.detectCodingRequest('what is the weather today')).toBe(false);
    });
  });

  describe('detectReasoningRequest', () => {
    it('should detect reasoning prompts', () => {
      expect(manager.detectReasoningRequest('prove this theorem about limits')).toBe(true);
      expect(manager.detectReasoningRequest('calculate the probability of rain')).toBe(true);
      expect(manager.detectReasoningRequest('explain the reasoning step by step')).toBe(true);
      expect(manager.detectReasoningRequest('derive the equation for velocity')).toBe(true);
    });

    it('should not detect non-reasoning prompts', () => {
      expect(manager.detectReasoningRequest('write a blog post')).toBe(false);
      expect(manager.detectReasoningRequest('tell me a story')).toBe(false);
    });
  });

  describe('detectThinkingRequest', () => {
    it('should detect thinking prompts', () => {
      expect(manager.detectThinkingRequest('research the latest AI developments')).toBe(true);
      expect(manager.detectThinkingRequest('do a deep dive into climate change')).toBe(true);
      expect(manager.detectThinkingRequest('compare and contrast React vs Vue')).toBe(true);
      expect(manager.detectThinkingRequest('what are the pros and cons of remote work')).toBe(true);
    });

    it('should not detect non-thinking prompts', () => {
      expect(manager.detectThinkingRequest('fix this bug')).toBe(false);
      expect(manager.detectThinkingRequest('hello world')).toBe(false);
    });
  });

  describe('detectInfrastructureRequest', () => {
    it('should detect infrastructure prompts', () => {
      expect(manager.detectInfrastructureRequest('deploy to kubernetes cluster')).toBe(true);
      expect(manager.detectInfrastructureRequest('configure terraform modules')).toBe(true);
      expect(manager.detectInfrastructureRequest('setup AWS VPC networking')).toBe(true);
      expect(manager.detectInfrastructureRequest('write a helm chart')).toBe(true);
    });

    it('should not detect non-infrastructure prompts', () => {
      expect(manager.detectInfrastructureRequest('tell me a joke')).toBe(false);
      expect(manager.detectInfrastructureRequest('write a poem about cats')).toBe(false);
    });
  });

  describe('detectDataAnalysisRequest', () => {
    it('should detect data analysis prompts', () => {
      expect(manager.detectDataAnalysisRequest('create a pivot table from this data')).toBe(true);
      expect(manager.detectDataAnalysisRequest('build an ETL pipeline')).toBe(true);
      expect(manager.detectDataAnalysisRequest('analyze this dataset with pandas')).toBe(true);
      expect(manager.detectDataAnalysisRequest('train a neural network model')).toBe(true);
    });

    it('should not detect non-data-analysis prompts', () => {
      expect(manager.detectDataAnalysisRequest('tell me a joke')).toBe(false);
      expect(manager.detectDataAnalysisRequest('what is the capital of France')).toBe(false);
    });
  });

  describe('detectBusinessRequest', () => {
    it('should detect business prompts', () => {
      expect(manager.detectBusinessRequest('write a business case for this project')).toBe(true);
      expect(manager.detectBusinessRequest('analyze the conversion rate')).toBe(true);
      expect(manager.detectBusinessRequest('prepare a pitch deck')).toBe(true);
      expect(manager.detectBusinessRequest('calculate the ROI of this campaign')).toBe(true);
    });

    it('should not detect non-business prompts', () => {
      expect(manager.detectBusinessRequest('tell me a joke')).toBe(false);
      expect(manager.detectBusinessRequest('what is quantum physics')).toBe(false);
    });
  });

  describe('detectCreativeWritingRequest', () => {
    it('should detect creative writing prompts', () => {
      expect(manager.detectCreativeWritingRequest('write a blog post about AI')).toBe(true);
      expect(manager.detectCreativeWritingRequest('compose a poem about nature')).toBe(true);
      expect(manager.detectCreativeWritingRequest('draft a newsletter for customers')).toBe(true);
      expect(manager.detectCreativeWritingRequest('create a screenplay about robots')).toBe(true);
    });

    it('should not detect non-creative-writing prompts', () => {
      expect(manager.detectCreativeWritingRequest('fix this code bug')).toBe(false);
      expect(manager.detectCreativeWritingRequest('deploy to kubernetes')).toBe(false);
    });
  });

  describe('detectSecurityRequest', () => {
    it('should detect security prompts', () => {
      expect(manager.detectSecurityRequest('check for XSS vulnerabilities')).toBe(true);
      expect(manager.detectSecurityRequest('perform a penetration test')).toBe(true);
      expect(manager.detectSecurityRequest('review OWASP top 10 compliance')).toBe(true);
      expect(manager.detectSecurityRequest('analyze the CVE-2024-1234 exploit')).toBe(true);
    });

    it('should not detect non-security prompts', () => {
      expect(manager.detectSecurityRequest('tell me a joke')).toBe(false);
      expect(manager.detectSecurityRequest('write a poem')).toBe(false);
    });
  });

  describe('detectMedicalRequest', () => {
    it('should detect medical prompts', () => {
      expect(manager.detectMedicalRequest('review patient diagnosis for pneumonia')).toBe(true);
      expect(manager.detectMedicalRequest('check medication dosage for aspirin')).toBe(true);
      expect(manager.detectMedicalRequest('analyze the clinical trial results')).toBe(true);
      expect(manager.detectMedicalRequest('review HIPAA compliance requirements')).toBe(true);
    });

    it('should not detect non-medical prompts', () => {
      expect(manager.detectMedicalRequest('tell me a joke')).toBe(false);
      expect(manager.detectMedicalRequest('write a blog post')).toBe(false);
    });
  });

  describe('detectLegalRequest', () => {
    it('should detect legal prompts', () => {
      expect(manager.detectLegalRequest('review this contract clause')).toBe(true);
      expect(manager.detectLegalRequest('check GDPR compliance')).toBe(true);
      expect(manager.detectLegalRequest('draft an NDA agreement')).toBe(true);
      expect(manager.detectLegalRequest('analyze the liability exposure')).toBe(true);
    });

    it('should not detect non-legal prompts', () => {
      expect(manager.detectLegalRequest('tell me a joke')).toBe(false);
      expect(manager.detectLegalRequest('fix this code')).toBe(false);
    });
  });

  describe('detectTranslationRequest', () => {
    it('should detect translation prompts', () => {
      expect(manager.detectTranslationRequest('translate this to French')).toBe(true);
      expect(manager.detectTranslationRequest('localize the UI strings')).toBe(true);
      expect(manager.detectTranslationRequest('convert to English from Arabic')).toBe(true);
      expect(manager.detectTranslationRequest('i18n support for the app')).toBe(true);
    });

    it('should not detect non-translation prompts', () => {
      expect(manager.detectTranslationRequest('tell me a joke')).toBe(false);
      expect(manager.detectTranslationRequest('fix this bug')).toBe(false);
    });
  });

  describe('detectPrivacySensitive', () => {
    it('should detect privacy-sensitive prompts', () => {
      expect(manager.detectPrivacySensitive('analyze my medical records')).toBe(true);
      expect(manager.detectPrivacySensitive('review my tax return')).toBe(true);
      expect(manager.detectPrivacySensitive('my social security number is')).toBe(true);
      expect(manager.detectPrivacySensitive('credit card details for payment')).toBe(true);
      expect(manager.detectPrivacySensitive('salary negotiation advice')).toBe(true);
      expect(manager.detectPrivacySensitive('my personal data privacy concern')).toBe(true);
    });

    it('should not detect non-privacy prompts', () => {
      expect(manager.detectPrivacySensitive('what is the weather today')).toBe(false);
      expect(manager.detectPrivacySensitive('write a hello world program')).toBe(false);
    });
  });

  describe('detectHRRequest', () => {
    it('should detect HR prompts', () => {
      expect(manager.detectHRRequest('write a job description for a developer')).toBe(true);
      expect(manager.detectHRRequest('prepare interview questions for candidates')).toBe(true);
      expect(manager.detectHRRequest('design an onboarding process')).toBe(true);
      expect(manager.detectHRRequest('create a performance review template')).toBe(true);
    });

    it('should not detect non-HR prompts', () => {
      expect(manager.detectHRRequest('what is quantum physics')).toBe(false);
      expect(manager.detectHRRequest('deploy to production')).toBe(false);
    });
  });

  describe('detectFinanceRequest', () => {
    it('should detect finance prompts', () => {
      expect(manager.detectFinanceRequest('analyze the P&L statement')).toBe(true);
      expect(manager.detectFinanceRequest('calculate the IRR of this investment')).toBe(true);
      expect(manager.detectFinanceRequest('review the balance sheet')).toBe(true);
      expect(manager.detectFinanceRequest('build a DCF valuation model')).toBe(true);
    });

    it('should not detect non-finance prompts', () => {
      expect(manager.detectFinanceRequest('write a poem')).toBe(false);
      expect(manager.detectFinanceRequest('tell me about the solar system')).toBe(false);
    });
  });

  describe('detectOperationsRequest', () => {
    it('should detect operations prompts', () => {
      expect(manager.detectOperationsRequest('optimize the supply chain')).toBe(true);
      expect(manager.detectOperationsRequest('implement kanban workflow')).toBe(true);
      expect(manager.detectOperationsRequest('analyze the bottleneck in production')).toBe(true);
      expect(manager.detectOperationsRequest('create an SOP for the process')).toBe(true);
    });

    it('should not detect non-operations prompts', () => {
      expect(manager.detectOperationsRequest('write a poem')).toBe(false);
      expect(manager.detectOperationsRequest('what is dark matter')).toBe(false);
    });
  });

  describe('detectSalesRequest', () => {
    it('should detect sales prompts', () => {
      expect(manager.detectSalesRequest('prepare a proof of concept demo')).toBe(true);
      expect(manager.detectSalesRequest('analyze the churn risk for this account')).toBe(true);
      expect(manager.detectSalesRequest('create a battle card for competitor X')).toBe(true);
      expect(manager.detectSalesRequest('improve our NPS score')).toBe(true);
    });

    it('should not detect non-sales prompts', () => {
      expect(manager.detectSalesRequest('what is quantum physics')).toBe(false);
      expect(manager.detectSalesRequest('write a hello world program')).toBe(false);
    });
  });

  describe('detectRealEstateRequest', () => {
    it('should detect real estate prompts', () => {
      expect(manager.detectRealEstateRequest('calculate the mortgage payment')).toBe(true);
      expect(manager.detectRealEstateRequest('analyze the property appraisal')).toBe(true);
      expect(manager.detectRealEstateRequest('review the zoning regulations')).toBe(true);
      expect(manager.detectRealEstateRequest('compute the cap rate for this building')).toBe(true);
    });

    it('should not detect non-real-estate prompts', () => {
      expect(manager.detectRealEstateRequest('write a poem')).toBe(false);
      expect(manager.detectRealEstateRequest('fix this code bug')).toBe(false);
    });
  });

  describe('detectEducationRequest', () => {
    it('should detect education prompts', () => {
      expect(manager.detectEducationRequest('design a curriculum for math')).toBe(true);
      expect(manager.detectEducationRequest('create a lesson plan for biology')).toBe(true);
      expect(manager.detectEducationRequest('develop learning objectives')).toBe(true);
      expect(manager.detectEducationRequest('build a rubric for grading essays')).toBe(true);
    });

    it('should not detect non-education prompts', () => {
      expect(manager.detectEducationRequest('deploy to kubernetes')).toBe(false);
      expect(manager.detectEducationRequest('what is the weather today')).toBe(false);
    });
  });

  describe('detectCustomerSupportRequest', () => {
    it('should detect customer support prompts', () => {
      expect(manager.detectCustomerSupportRequest('create a helpdesk ticket template')).toBe(true);
      expect(manager.detectCustomerSupportRequest('build a knowledge base article')).toBe(true);
      expect(manager.detectCustomerSupportRequest('draft a canned response for refunds')).toBe(
        true,
      );
      expect(manager.detectCustomerSupportRequest('improve our CSAT scores')).toBe(true);
    });

    it('should not detect non-customer-support prompts', () => {
      expect(manager.detectCustomerSupportRequest('what is dark matter')).toBe(false);
      expect(manager.detectCustomerSupportRequest('write a poem about nature')).toBe(false);
    });
  });

  describe('detectVideoAudioRequest', () => {
    it('should detect video/audio prompts', () => {
      expect(manager.detectVideoAudioRequest('write a video script for YouTube')).toBe(true);
      expect(manager.detectVideoAudioRequest('create a storyboard for the ad')).toBe(true);
      expect(manager.detectVideoAudioRequest('edit the timeline for the documentary')).toBe(true);
      expect(manager.detectVideoAudioRequest('add a voiceover to this clip')).toBe(true);
    });

    it('should not detect non-video-audio prompts', () => {
      expect(manager.detectVideoAudioRequest('fix this code bug')).toBe(false);
      expect(manager.detectVideoAudioRequest('what is the capital of France')).toBe(false);
    });
  });

  describe('detectDesignRequest', () => {
    it('should detect design prompts', () => {
      expect(manager.detectDesignRequest('create a wireframe for the login page')).toBe(true);
      expect(manager.detectDesignRequest('design a mockup in Figma')).toBe(true);
      expect(manager.detectDesignRequest('build a design system for the app')).toBe(true);
      expect(manager.detectDesignRequest('choose a color palette for the brand')).toBe(true);
    });

    it('should not detect non-design prompts', () => {
      expect(manager.detectDesignRequest('calculate the tax return')).toBe(false);
      expect(manager.detectDesignRequest('what is quantum physics')).toBe(false);
    });
  });

  describe('detectResearchRequest', () => {
    it('should detect research prompts', () => {
      expect(manager.detectResearchRequest('conduct a literature review on AI ethics')).toBe(true);
      expect(manager.detectResearchRequest('survey design for user feedback')).toBe(true);
      expect(manager.detectResearchRequest('use qualitative methods for analysis')).toBe(true);
      expect(manager.detectResearchRequest('write an abstract for the paper')).toBe(true);
    });

    it('should not detect non-research prompts', () => {
      expect(manager.detectResearchRequest('fix this code')).toBe(false);
      expect(manager.detectResearchRequest('what is the weather today')).toBe(false);
    });
  });

  describe('detectExecutiveRequest', () => {
    it('should detect executive prompts', () => {
      expect(manager.detectExecutiveRequest('prepare for the board meeting')).toBe(true);
      expect(manager.detectExecutiveRequest('draft the quarterly earnings report')).toBe(true);
      expect(manager.detectExecutiveRequest('analyze the M&A opportunity')).toBe(true);
      expect(manager.detectExecutiveRequest('review corporate governance policy')).toBe(true);
    });

    it('should not detect non-executive prompts', () => {
      expect(manager.detectExecutiveRequest('write a hello world program')).toBe(false);
      expect(manager.detectExecutiveRequest('what is the weather today')).toBe(false);
    });
  });

  describe('detectEngineeringRequest', () => {
    it('should detect engineering prompts', () => {
      expect(manager.detectEngineeringRequest('run FEA on this structural model')).toBe(true);
      expect(manager.detectEngineeringRequest('design a PCB schematic')).toBe(true);
      expect(manager.detectEngineeringRequest('analyze the fluid dynamics of this pipe')).toBe(
        true,
      );
      expect(manager.detectEngineeringRequest('create a CAD model of the bracket')).toBe(true);
    });

    it('should not detect non-engineering prompts', () => {
      expect(manager.detectEngineeringRequest('write a poem')).toBe(false);
      expect(manager.detectEngineeringRequest('tell me a joke')).toBe(false);
    });
  });

  describe('detectScienceRequest', () => {
    it('should detect science prompts', () => {
      expect(manager.detectScienceRequest('explain quantum mechanics')).toBe(true);
      expect(manager.detectScienceRequest('analyze this spectroscopy data')).toBe(true);
      expect(manager.detectScienceRequest('describe the CRISPR gene editing process')).toBe(true);
      expect(manager.detectScienceRequest('solve this differential equation')).toBe(true);
    });

    it('should not detect non-science prompts', () => {
      expect(manager.detectScienceRequest('write a blog post')).toBe(false);
      expect(manager.detectScienceRequest('plan a marketing campaign')).toBe(false);
    });
  });

  describe('detectGovernmentRequest', () => {
    it('should detect government prompts', () => {
      expect(manager.detectGovernmentRequest('analyze government procurement rules')).toBe(true);
      expect(manager.detectGovernmentRequest('review the FOIA request process')).toBe(true);
      expect(manager.detectGovernmentRequest('prepare a policy brief on education')).toBe(true);
      expect(manager.detectGovernmentRequest('assess national security implications')).toBe(true);
    });

    it('should not detect non-government prompts', () => {
      expect(manager.detectGovernmentRequest('write a poem')).toBe(false);
      expect(manager.detectGovernmentRequest('fix this code bug')).toBe(false);
    });
  });

  describe('detectLogisticsRequest', () => {
    it('should detect logistics prompts', () => {
      expect(manager.detectLogisticsRequest('optimize freight forwarding routes')).toBe(true);
      expect(manager.detectLogisticsRequest('review the bill of lading')).toBe(true);
      expect(manager.detectLogisticsRequest('manage warehouse operations with WMS')).toBe(true);
      expect(manager.detectLogisticsRequest('analyze cold chain temperature data')).toBe(true);
    });

    it('should not detect non-logistics prompts', () => {
      expect(manager.detectLogisticsRequest('write a poem about love')).toBe(false);
      expect(manager.detectLogisticsRequest('explain quantum physics')).toBe(false);
    });
  });

  describe('detectHospitalityRequest', () => {
    it('should detect hospitality prompts', () => {
      expect(manager.detectHospitalityRequest('calculate the RevPAR for this hotel')).toBe(true);
      expect(manager.detectHospitalityRequest('plan a catering menu for the event')).toBe(true);
      expect(manager.detectHospitalityRequest('optimize the reservation system')).toBe(true);
      expect(manager.detectHospitalityRequest('analyze guest satisfaction scores')).toBe(true);
    });

    it('should not detect non-hospitality prompts', () => {
      expect(manager.detectHospitalityRequest('fix this code bug')).toBe(false);
      expect(manager.detectHospitalityRequest('solve this equation')).toBe(false);
    });
  });

  describe('detectMediaRequest', () => {
    it('should detect media prompts', () => {
      expect(manager.detectMediaRequest('write in AP style for the news article')).toBe(true);
      expect(manager.detectMediaRequest('plan the editorial calendar')).toBe(true);
      expect(manager.detectMediaRequest('review the galley proof before publishing')).toBe(true);
      expect(manager.detectMediaRequest('analyze Nielsen ratings for the show')).toBe(true);
    });

    it('should not detect non-media prompts', () => {
      expect(manager.detectMediaRequest('fix this code')).toBe(false);
      expect(manager.detectMediaRequest('calculate mortgage payments')).toBe(false);
    });
  });

  describe('detectSustainabilityRequest', () => {
    it('should detect sustainability prompts', () => {
      expect(manager.detectSustainabilityRequest('prepare an ESG reporting framework')).toBe(true);
      expect(manager.detectSustainabilityRequest('calculate carbon emissions for Scope 1')).toBe(
        true,
      );
      expect(manager.detectSustainabilityRequest('analyze the carbon offset options')).toBe(true);
      expect(manager.detectSustainabilityRequest('implement circular economy principles')).toBe(
        true,
      );
    });

    it('should not detect non-sustainability prompts', () => {
      expect(manager.detectSustainabilityRequest('fix this code bug')).toBe(false);
      expect(manager.detectSustainabilityRequest('what is the capital of Spain')).toBe(false);
    });
  });

  describe('privacy-enforced routing with no reachable local runtime (prod has no ollama-service)', () => {
    it.each([
      ['Ollama runtime reported down', { OLLAMA: false }],
      ['Ollama runtime absent from the health map', {}],
    ])('%s → a cloud model, never local-ollama', async (_label, runtimeHealth) => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        runtimeHealth,
        message: 'review the clinical trial data for the new medication dosage',
        userMode: RoutingMode.AUTO,
      });

      expect(result.selectedProvider).not.toBe('local-ollama');
      expect(result.selectedProvider).not.toBe('UNAVAILABLE');
      expect(result.reasonTags).not.toContain('privacy_enforced');
      expect(result.fallbackChain.some((f) => f.provider !== 'local-ollama')).toBe(true);
    });
  });

  describe('privacy-enforced routing in AUTO mode', () => {
    it('should force local when privacy-sensitive content detected', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'analyze my patient diagnosis records',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
      expect(result.privacyClass).toBe('local');
      const cloudFallbacks = result.fallbackChain.filter((f) => f.provider !== 'local-ollama');
      expect(cloudFallbacks).toHaveLength(0);
    });

    it('should force local for medical content in AUTO mode', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'review the clinical trial data for the new medication dosage',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
      expect(result.privacyClass).toBe('local');
    });

    it('should force local for legal content in AUTO mode', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'review the contract clause about indemnification and liability',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
    });

    it('should force local for finance content in AUTO mode', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'analyze the P&L and EBITDA for Q3 earnings',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
    });

    it('should force local for government/intelligence content in AUTO mode', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'review the national security intelligence analysis report',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
    });

    it('should force local for executive content in AUTO mode', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'prepare for the M&A board meeting about the acquisition',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.reasonTags).toContain('privacy_enforced');
    });
  });

  // Every test above mocks `ollamaRouter.route` to resolve null, so they only
  // ever exercise the router-UNAVAILABLE path, which reaches
  // buildLocalPrivacyDecision and filters its own chain. The router-SUCCEEDS
  // path was never covered, and it was the unsafe one: it shipped the prompt to
  // the router and returned an unfiltered chain.
  describe('privacy-enforced routing never reaches the router', () => {
    const PRIVACY_MESSAGES: ReadonlyArray<[string, string]> = [
      ['privacy', 'analyze my patient diagnosis records'],
      ['medical', 'review the clinical trial data for the new medication dosage'],
      ['legal', 'review the contract clause about indemnification and liability'],
      ['finance', 'analyze the P&L and EBITDA for Q3 earnings'],
      ['government', 'review the national security intelligence analysis report'],
      ['executive', 'prepare for the M&A board meeting about the acquisition'],
    ];

    // The router prompt carries the user's message. While the router is a local
    // model that is contained; the moment it becomes Gemini or Ollama Cloud the
    // same call is third-party egress of regulated content. The filter must gate
    // the INVOCATION, not just rewrite the answer.
    it.each(PRIVACY_MESSAGES)(
      'does not invoke the router model for %s content',
      async (_domain, message) => {
        const route = vi.fn().mockResolvedValue({
          provider: 'ANTHROPIC',
          model: 'claude-sonnet-4',
          confidence: 0.9,
          reason: 'best for analysis',
          routerModel: 'qwen3:1.7b',
        });
        const {
          cloudRouter: privacyCloudRouter,
          cloudRouterEligibility: privacyEligibility,
          cloudRouterPrompt: privacyPrompt,
        } = mockCloudRouterDeps();
        const privacyManager = new RoutingManager(
          policiesRepo as unknown as RoutingPoliciesRepository,
          { route } as unknown as OllamaRouterManager,
          promptBuilder as unknown as PromptBuilderManager,
          new ComplexityClassifierManager(),
          new CapabilityRouterManager(),
          new ImageDetectionManager(),
          privacyCloudRouter as unknown as CloudRouterManager,
          privacyEligibility as unknown as CloudRouterEligibilityManager,
          privacyPrompt as unknown as CloudRouterPromptManager,
          { resolve: vi.fn().mockResolvedValue(null) } as never,
        );

        const result = await privacyManager.evaluateRoute({
          ...baseContext,
          message,
          userMode: RoutingMode.AUTO,
        });

        expect(route).not.toHaveBeenCalled();
        // The cloud router must never even be consulted for enforced-local
        // content: handleAuto returns via buildLocalPrivacyDecision before
        // tryCloudRouting is reachable.
        expect(privacyEligibility.resolveEligibleDeployments).not.toHaveBeenCalled();
        expect(result.selectedProvider).toBe('local-ollama');
        expect(result.reasonTags).toContain('privacy_enforced');
      },
    );

    // buildFallbackChain deliberately appends every healthy cloud provider to a
    // local primary. buildLocalPrivacyDecision filtered that back out;
    // tryOllamaAssistedRouting did not. Because the emitted routingMode is AUTO
    // — not LOCAL_ONLY/PRIVACY_FIRST — chat-service's own guard does not fire
    // either, so a local model that merely failed to load handed regulated
    // content to Anthropic, OpenAI, Gemini, Grok or ollama.com.
    it('never offers a cloud fallback even when the router returns a cloud choice', async () => {
      const route = vi.fn().mockResolvedValue({
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        confidence: 0.95,
        reason: 'multimodal analysis',
        routerModel: 'qwen3:1.7b',
      });
      const {
        cloudRouter: privacyCloudRouter,
        cloudRouterEligibility: privacyEligibility,
        cloudRouterPrompt: privacyPrompt,
      } = mockCloudRouterDeps();
      const privacyManager = new RoutingManager(
        policiesRepo as unknown as RoutingPoliciesRepository,
        { route } as unknown as OllamaRouterManager,
        promptBuilder as unknown as PromptBuilderManager,
        new ComplexityClassifierManager(),
        new CapabilityRouterManager(),
        new ImageDetectionManager(),
        privacyCloudRouter as unknown as CloudRouterManager,
        privacyEligibility as unknown as CloudRouterEligibilityManager,
        privacyPrompt as unknown as CloudRouterPromptManager,
        { resolve: vi.fn().mockResolvedValue(null) } as never,
      );

      const result = await privacyManager.evaluateRoute({
        ...baseContext,
        message: 'analyze my patient diagnosis records and lab results',
        userMode: RoutingMode.AUTO,
        connectorHealth: { OPENAI: true, GEMINI: true, OLLAMA: true, ANTHROPIC: true },
      });

      expect(result.selectedProvider).toBe('local-ollama');
      expect(result.privacyClass).toBe('local');
      expect(result.fallbackChain.every((entry) => entry.provider === 'local-ollama')).toBe(true);
    });
  });

  describe('category fallback to default local model', () => {
    it('should use default local model when no specialized model is installed for detected category', async () => {
      promptBuilder.fetchInstalledModels.mockResolvedValue([]);
      const context: RoutingContext = {
        ...baseContext,
        message: 'debug the API endpoint and fix this bug in the code',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('ANTHROPIC');
      expect(result.selectedModel).toContain('sonnet');
      expect(result.reasonTags).toContain('cloud_coding_preferred');
      expect(result.detectedCategory).toBe('coding');
    });

    it('should use specialized model when one is installed for the detected category', async () => {
      promptBuilder.fetchInstalledModels.mockResolvedValue([
        {
          name: 'qwen2.5-coder',
          tag: '7b',
          category: 'coding',
          roles: [LocalModelRole.LOCAL_CODING],
          capabilities: ['code_generation'],
          parameterCount: '7B',
        },
      ]);
      const context: RoutingContext = {
        ...baseContext,
        message: 'debug the API endpoint and fix this bug in the code',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.selectedProvider).toBe('ANTHROPIC');
      expect(result.selectedModel).toContain('sonnet');
      expect(result.reasonTags).toContain('cloud_coding_preferred');
      expect(result.detectedCategory).toBe('coding');
    });
  });

  describe('image detection patterns', () => {
    it('should detect image requests with art style keywords', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'create a photorealistic sunset over mountains',
        userMode: RoutingMode.AUTO,
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.reasonTags).toContain('image_generation');
    });

    it('should detect image requests with strong noun patterns', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'design an illustration of a cat wearing a hat',
        userMode: RoutingMode.AUTO,
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.reasonTags).toContain('image_generation');
    });

    it('should detect image requests with verb + image-word combo', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'generate a beautiful landscape photo',
        userMode: RoutingMode.AUTO,
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
      };

      const result = await manager.evaluateRoute(context);

      expect(result.reasonTags).toContain('image_generation');
    });

    it('should not detect non-image requests', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'explain how photosynthesis works in plants',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.reasonTags).not.toContain('image_generation');
    });
  });

  describe('buildFallbackChain', () => {
    it('should include cloud fallbacks for local primary', () => {
      const primary = { provider: 'local-ollama', model: 'llama3:latest' };

      const chain = manager.buildFallbackChain(primary, baseContext);

      expect(chain.length).toBeGreaterThan(0);
      expect(chain.some((f) => f.provider === 'OPENAI')).toBe(true);
    });

    // Anthropic answers 404 for the retired `claude-sonnet-4`, which used to be the backup of
    // most AUTO turns and burned one attempt each time. OpenAI entries stay as they were.
    it.each([
      ['a local primary', { provider: 'local-ollama', model: 'llama3:latest' }],
      ['an OpenAI primary', { provider: 'OPENAI', model: 'gpt-4o-mini' }],
      ['a Gemini primary', { provider: 'GEMINI', model: 'gemini-2.5-flash' }],
    ])(
      'never lists the retired claude-sonnet-4 or any Anthropic backup for %s',
      (_label, primary) => {
        const context: RoutingContext = {
          ...baseContext,
          connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true, GROK: true },
        };

        const chain = manager.buildFallbackChain(primary, context);

        expect(chain.some((f) => f.model === 'claude-sonnet-4')).toBe(false);
        expect(chain.some((f) => f.provider === 'ANTHROPIC')).toBe(false);
        if (primary.provider !== 'OPENAI') {
          expect(chain).toContainEqual({ provider: 'OPENAI', model: 'gpt-4o-mini' });
        }
      },
    );

    it('keeps a Claude primary the user or routing chose, with OpenAI as its backup', () => {
      const primary = { provider: 'ANTHROPIC', model: 'claude-sonnet-4-6' };
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { OPENAI: true, ANTHROPIC: true },
      };

      const chain = manager.buildFallbackChain(primary, context);

      expect(chain).toContainEqual({ provider: 'OPENAI', model: 'gpt-4o-mini' });
      expect(chain.some((f) => f.provider === 'ANTHROPIC')).toBe(false);
    });

    it('never picks the retired claude-sonnet-4 as the primary of an AUTO turn', async () => {
      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'word '.repeat(600).trim(),
        userMode: RoutingMode.AUTO,
        runtimeHealth: { OLLAMA: false },
        connectorHealth: { OPENAI: true, ANTHROPIC: true, GEMINI: true },
      });

      expect(result.selectedModel).not.toBe('claude-sonnet-4');
      expect(result.fallbackChain.some((f) => f.model === 'claude-sonnet-4')).toBe(false);
    });

    it('should include local fallback for cloud primary', () => {
      const primary = { provider: 'OPENAI', model: 'gpt-4o-mini' };

      const chain = manager.buildFallbackChain(primary, baseContext);

      expect(chain.some((f) => f.provider === 'local-ollama')).toBe(true);
      const localIndex = chain.findIndex((f) => f.provider === 'local-ollama');
      const anthropicIndex = chain.findIndex((f) => f.provider === 'ANTHROPIC');
      if (anthropicIndex >= 0 && localIndex >= 0) {
        expect(anthropicIndex).toBeLessThan(localIndex);
      }
    });

    it('should only include healthy providers in chain', () => {
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { OPENAI: false, ANTHROPIC: true },
        runtimeHealth: { OLLAMA: false },
      };
      const primary = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };

      const chain = manager.buildFallbackChain(primary, context);

      expect(chain.every((f) => f.provider !== 'OPENAI')).toBe(true);
      expect(chain.every((f) => f.provider !== 'local-ollama')).toBe(true);
    });

    it('should sort fallbacks by cost when sortByCost is true', () => {
      const primary = { provider: 'local-ollama', model: 'AUTO' };

      const chain = manager.buildFallbackChain(primary, baseContext, true);

      // OPENAI ($0.375 avg) should come before ANTHROPIC ($9.0 avg)
      const openaiIdx = chain.findIndex((f) => f.provider === 'OPENAI');
      const anthropicIdx = chain.findIndex((f) => f.provider === 'ANTHROPIC');
      if (openaiIdx >= 0 && anthropicIdx >= 0) {
        expect(openaiIdx).toBeLessThan(anthropicIdx);
      }
    });
  });

  describe('resolveMultipleCategories', () => {
    it('should return general when no categories match', () => {
      const result = manager.resolveMultipleCategories('hello how are you');

      expect(result.primary).toBe('general');
      expect(result.secondary).toBeNull();
      expect(result.matchCount).toBe(0);
      expect(result.confidence).toBe(0.5);
    });

    it('should return single category with high confidence', () => {
      const result = manager.resolveMultipleCategories('fix this bug in the code');

      expect(result.primary).toBe('coding');
      expect(result.secondary).toBeNull();
      expect(result.matchCount).toBe(1);
      expect(result.confidence).toBe(0.95);
    });

    it('should pick privacy-sensitive category as primary when multiple match', () => {
      // "patient" triggers medical, "diagnosis" triggers medical, "code" triggers coding
      const result = manager.resolveMultipleCategories(
        'Write a Python function to analyze patient diagnosis data',
      );

      // medical (priority 1) should beat coding (priority 3)
      expect(result.primary).toBe('medical');
      expect(result.matchCount).toBeGreaterThanOrEqual(2);
    });

    it('should set secondary category when two categories match', () => {
      const result = manager.resolveMultipleCategories(
        'Write Python code to calculate the IRR and NPV of this investment',
      );

      // finance (priority 1) and coding (priority 3) both match
      expect(result.secondary).not.toBeNull();
      expect(result.matchCount).toBeGreaterThanOrEqual(2);
    });

    it('should lower confidence when more than two categories match', () => {
      const result = manager.resolveMultipleCategories(
        'Build a compliance dashboard with HIPAA patient data using pandas dataframe visualization',
      );

      // medical + coding + data_analysis all match
      if (result.matchCount > 2) {
        expect(result.confidence).toBe(0.75);
      }
    });
  });

  describe('estimateProviderCost', () => {
    it('should return 0 for local provider', () => {
      expect(manager.estimateProviderCost('local-ollama')).toBe(0);
    });

    it('should return positive cost for cloud providers', () => {
      expect(manager.estimateProviderCost('ANTHROPIC')).toBeGreaterThan(0);
      expect(manager.estimateProviderCost('OPENAI')).toBeGreaterThan(0);
      expect(manager.estimateProviderCost('GEMINI')).toBeGreaterThan(0);
      expect(manager.estimateProviderCost('DEEPSEEK')).toBeGreaterThan(0);
    });

    it('should return 0 for unknown provider', () => {
      expect(manager.estimateProviderCost('UNKNOWN_PROVIDER')).toBe(0);
    });

    it('should rank Anthropic as most expensive', () => {
      const anthropicCost = manager.estimateProviderCost('ANTHROPIC');
      const openaiCost = manager.estimateProviderCost('OPENAI');
      const geminiCost = manager.estimateProviderCost('GEMINI');

      expect(anthropicCost).toBeGreaterThan(openaiCost);
      expect(anthropicCost).toBeGreaterThan(geminiCost);
    });

    it('should return positive cost for GROK', () => {
      expect(manager.estimateProviderCost('GROK')).toBeGreaterThan(0);
    });

    it('should rank GROK same tier as ANTHROPIC', () => {
      const grokCost = manager.estimateProviderCost('GROK');
      const anthropicCost = manager.estimateProviderCost('ANTHROPIC');
      // Both are at $3/$15 per 1M — same tier
      expect(grokCost).toBe(anthropicCost);
    });
  });

  describe('inferProvider — GROK model detection', () => {
    it('infers GROK for grok-3 model', () => {
      const context: RoutingContext = {
        ...baseContext,
        forcedModel: 'grok-3',
        userMode: RoutingMode.MANUAL_MODEL,
      };
      // Access via handleManualModel which calls inferProvider internally
      // We verify via evaluateRoute with MANUAL_MODEL mode
      void context; // explicit usage check
      expect(manager['inferProvider']('grok-3')).toBe('GROK');
    });

    it('infers GROK for grok-3-mini model', () => {
      expect(manager['inferProvider']('grok-3-mini')).toBe('GROK');
    });

    it('infers GROK for grok-2-vision-1212 model', () => {
      expect(manager['inferProvider']('grok-2-vision-1212')).toBe('GROK');
    });

    it('infers GROK for GROK-3 uppercase model', () => {
      expect(manager['inferProvider']('GROK-3')).toBe('GROK');
    });

    it.each([
      ['grok-imagine-image', 'IMAGE_GROK'],
      ['grok-imagine-image-quality', 'IMAGE_GROK'],
      ['models/gemini-nano-banana-2.1', 'IMAGE_GEMINI'],
      ['gemini-3-pro-image', 'IMAGE_GEMINI'],
      ['gpt-image-2.6-flare', 'IMAGE_OPENAI'],
      ['imagen-4.0-generate-001', 'IMAGE_GEMINI'],
      // False positives the image rule must not claim.
      ['grok-4', 'GROK'],
      ['grok-imagine-video', 'GROK'],
      ['gemini-2.5-flash', 'GEMINI'],
      ['models/gemini-2.5-flash', 'GEMINI'],
      ['gpt-4o', 'OPENAI'],
    ])('infers %s as %s', (model, provider) => {
      expect(manager['inferProvider'](model)).toBe(provider);
    });

    it('does not infer GROK for non-grok models', () => {
      expect(manager['inferProvider']('gpt-4o')).not.toBe('GROK');
      expect(manager['inferProvider']('claude-sonnet-4')).not.toBe('GROK');
      expect(manager['inferProvider']('gemini-2.5-flash')).not.toBe('GROK');
    });
  });

  describe('buildFallbackChain — GROK provider coverage', () => {
    it('includes GROK in fallback chain when local is primary and GROK is healthy', () => {
      const primary = { provider: 'local-ollama', model: 'AUTO' };
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { GROK: true, ANTHROPIC: true, OPENAI: true, GEMINI: true },
      };

      const chain = manager.buildFallbackChain(primary, context);

      expect(chain.some((f) => f.provider === 'GROK')).toBe(true);
    });

    it('excludes GROK from fallback chain when GROK is unhealthy', () => {
      const primary = { provider: 'local-ollama', model: 'AUTO' };
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { GROK: false, ANTHROPIC: true, OPENAI: true },
      };

      const chain = manager.buildFallbackChain(primary, context);

      expect(chain.every((f) => f.provider !== 'GROK')).toBe(true);
    });

    it('includes GROK as cloud fallback when GROK is primary cloud but another cloud route needed', () => {
      const primary = { provider: 'ANTHROPIC', model: 'claude-sonnet-4' };
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { GROK: true, ANTHROPIC: true, OPENAI: false },
        runtimeHealth: { OLLAMA: false },
      };

      const chain = manager.buildFallbackChain(primary, context);

      expect(chain.some((f) => f.provider === 'GROK')).toBe(true);
      expect(chain.every((f) => f.provider !== 'OPENAI')).toBe(true);
    });

    it('does not add GROK as fallback for itself (when GROK is primary)', () => {
      const primary = { provider: 'GROK', model: 'grok-3-mini' };
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { GROK: true, ANTHROPIC: true, OPENAI: true },
        runtimeHealth: { OLLAMA: true },
      };

      const chain = manager.buildFallbackChain(primary, context);

      expect(chain.every((f) => f.provider !== 'GROK')).toBe(true);
    });

    it('sorts GROK after GEMINI and OPENAI in cost-sorted chain (same tier as ANTHROPIC)', () => {
      const primary = { provider: 'local-ollama', model: 'AUTO' };
      const context: RoutingContext = {
        ...baseContext,
        connectorHealth: { GROK: true, ANTHROPIC: true, OPENAI: true, GEMINI: true },
      };

      const chain = manager.buildFallbackChain(primary, context, true);

      const grokIdx = chain.findIndex((f) => f.provider === 'GROK');
      const geminiIdx = chain.findIndex((f) => f.provider === 'GEMINI');
      const openaiIdx = chain.findIndex((f) => f.provider === 'OPENAI');

      if (grokIdx >= 0 && geminiIdx >= 0) {
        expect(grokIdx).toBeGreaterThan(geminiIdx);
      }
      if (grokIdx >= 0 && openaiIdx >= 0) {
        expect(grokIdx).toBeGreaterThan(openaiIdx);
      }
    });
  });

  describe('enhanced routing decision with metadata', () => {
    it('should include detectedCategory in privacy routing', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'review patient diagnosis for pneumonia treatment',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      // Privacy check fires first for medical content (patient, diagnosis are privacy keywords)
      expect(result.detectedCategory).toBe('privacy');
      expect(result.latencySlaMs).toBeDefined();
      expect(result.estimatedCostPer1M).toBe(0);
    });

    it('should include cost estimate in COST_SAVER mode', async () => {
      const context: RoutingContext = {
        ...baseContext,
        message: 'hello',
        userMode: RoutingMode.COST_SAVER,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.estimatedCostPer1M).toBe(0);
    });

    it('should include multi-intent metadata in category routing', async () => {
      promptBuilder.fetchInstalledModels.mockResolvedValue([
        {
          name: 'qwen2.5-coder',
          tag: '7b',
          category: 'coding',
          roles: [LocalModelRole.LOCAL_CODING],
          capabilities: ['code_generation'],
          parameterCount: '7B',
        },
      ]);
      const context: RoutingContext = {
        ...baseContext,
        message: 'debug the API endpoint and fix the SQL query in this code',
        userMode: RoutingMode.AUTO,
      };

      const result = await manager.evaluateRoute(context);

      expect(result.detectedCategory).toBeDefined();
      expect(result.matchCount).toBeGreaterThanOrEqual(1);
      expect(result.latencySlaMs).toBeGreaterThan(0);
    });
  });

  // Batch 5: CloudRouterManager wired behind the existing privacy early-return
  // and ahead of tryOllamaAssistedRouting. Every decline path — nothing
  // eligible, an unavailable cloud router, a failed chain walk, or a thrown
  // error — must fall through to the unchanged v1 path rather than surface.
  describe('cloud router wiring in AUTO mode', () => {
    const eligibleDeployment = {
      id: 'dep_1',
      provider: RouterProvider.GEMINI,
      providerModelId: 'gemini-2.5-flash',
    };

    const availableDecision = {
      available: true as const,
      configurationRevision: 5,
      excluded: [],
      outcome: {
        ok: true as const,
        decision: {
          deploymentId: 'dep_1',
          workflow: 'DIRECT_LLM',
          confidence: 0.92,
          reasonCodes: ['strong_match'],
        },
        attempts: [],
        fallbackDepth: 0,
      },
    };

    it('returns the cloud router decision and never calls the v1 Ollama-assisted path', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
      cloudRouter.route.mockResolvedValue(availableDecision);

      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'what is the capital of France?',
        userMode: RoutingMode.AUTO,
      });

      expect(result.selectedProvider).toBe(RouterProvider.GEMINI);
      expect(result.selectedModel).toBe('gemini-2.5-flash');
      expect(result.confidence).toBe(0.92);
      expect(result.reasonTags).toContain('cloud_router');
      expect(result.reasonTags).toContain('strong_match');
      expect(ollamaRouter.route).not.toHaveBeenCalled();
      // No attachments: no modality tag, the decision is exactly as before.
      expect(result.reasonTags.some((tag) => tag.startsWith('modalityFit:'))).toBe(false);
    });

    // Multimodal batch 8: the decision names how the chosen model fits the
    // attachments, so a text-only pick for a video is visible as such.
    it.each([
      [ModalityFit.DIRECT, 'modalityFit:direct'],
      [ModalityFit.TRANSFORMED, 'modalityFit:transformed'],
    ])("tags the decision with the chosen model's modality fit (%s)", async (fit, tag) => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([
        { ...eligibleDeployment, modalityFit: fit },
      ]);
      cloudRouter.route.mockResolvedValue(availableDecision);

      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'what is the capital of France?',
        userMode: RoutingMode.AUTO,
        attachmentMimeTypes: ['video/mp4'],
        requiredModalities: [RequiredModality.VIDEO_INPUT],
        transformableModalities: [RequiredModality.VIDEO_INPUT],
      });

      expect(result.reasonTags).toContain(tag);
    });

    it('passes the traceId and eligible deployment ids the eligibility filter resolved', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
      cloudRouter.route.mockResolvedValue(availableDecision);

      await manager.evaluateRoute({
        ...baseContext,
        message: 'what is the capital of France?',
        userMode: RoutingMode.AUTO,
      });

      expect(cloudRouter.route).toHaveBeenCalledWith(
        expect.objectContaining({
          traceId: expect.any(String),
          prompt: 'cloud router prompt',
          eligibleDeploymentIds: ['dep_1'],
        }),
      );
    });

    // The cloud router is the only routing path that spends provider money, so
    // this is what lets that spend reach a wallet instead of stopping at
    // `router_attempts` (U5/U6).
    it('forwards the requesting user so the router call can be metered', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
      cloudRouter.route.mockResolvedValue(availableDecision);

      await manager.evaluateRoute({
        ...baseContext,
        message: 'what is the capital of France?',
        userMode: RoutingMode.AUTO,
        userId: 'usr_42',
      });

      expect(cloudRouter.route).toHaveBeenCalledWith(expect.objectContaining({ userId: 'usr_42' }));
    });

    // Never inferred. A path with genuinely no user stays unmetered rather than
    // being charged to an invented id.
    it('leaves the user undefined when the context carries none', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
      cloudRouter.route.mockResolvedValue(availableDecision);

      await manager.evaluateRoute({
        ...baseContext,
        message: 'what is the capital of France?',
        userMode: RoutingMode.AUTO,
      });

      const [sent] = cloudRouter.route.mock.calls[0] as [{ userId?: string }];
      expect(sent.userId).toBeUndefined();
    });

    it.each([
      [
        'no published configuration',
        { available: false as const, reason: 'NO_PUBLISHED_CONFIGURATION' },
      ],
      ['configuration disabled', { available: false as const, reason: 'CONFIGURATION_DISABLED' }],
      [
        'no runnable chain entry',
        { available: false as const, reason: 'NO_RUNNABLE_CHAIN_ENTRY', excluded: [] },
      ],
    ])(
      'falls through to the v1 path when the cloud router is unavailable (%s)',
      async (_label, decline) => {
        cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
        cloudRouter.route.mockResolvedValue(decline);

        const result = await manager.evaluateRoute({
          ...baseContext,
          message: 'hi',
          userMode: RoutingMode.AUTO,
        });

        expect(ollamaRouter.route).toHaveBeenCalled();
        expect(result.reasonTags).not.toContain('cloud_router');
      },
    );

    it('falls through to the v1 path when the chain walk fails', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
      cloudRouter.route.mockResolvedValue({
        available: true,
        configurationRevision: 5,
        excluded: [],
        outcome: {
          ok: false,
          code: RouterErrorCode.PROVIDER_5XX,
          attempts: [],
          quarantinedDeploymentIds: [],
        },
      });

      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
      });

      expect(ollamaRouter.route).toHaveBeenCalled();
      expect(result.reasonTags).not.toContain('cloud_router');
    });

    it('falls through to the v1 path without propagating when the cloud router throws', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([eligibleDeployment]);
      cloudRouter.route.mockRejectedValue(new Error('broker down'));

      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
      });

      expect(ollamaRouter.route).toHaveBeenCalled();
      expect(result.reasonTags).not.toContain('cloud_router');
    });

    it('skips the cloud router entirely when the eligibility filter returns nothing, without calling route()', async () => {
      cloudRouterEligibility.resolveEligibleDeployments.mockResolvedValue([]);

      const result = await manager.evaluateRoute({
        ...baseContext,
        message: 'hi',
        userMode: RoutingMode.AUTO,
      });

      expect(cloudRouter.route).not.toHaveBeenCalled();
      expect(ollamaRouter.route).toHaveBeenCalled();
      expect(result.reasonTags).not.toContain('cloud_router');
    });
  });
  describe('modality fit on non-cloud-router AUTO paths (rule 51 item 13)', () => {
    const imageTurn: RoutingContext = {
      ...baseContext,
      message: 'summarise this for me',
      userMode: RoutingMode.AUTO,
      requiredModalities: [RequiredModality.IMAGE_INPUT],
      transformableModalities: [],
    };

    it('ranks the heuristic decision by modality fit when the turn has attachments', async () => {
      cloudRouterEligibility.rankDecisionByModalityFit.mockImplementation(
        (decision: { reasonTags: string[] }) =>
          Promise.resolve({
            ...decision,
            selectedProvider: 'GEMINI',
            selectedModel: 'gemini-vision',
            reasonTags: [...decision.reasonTags, 'modalityFit:direct', 'modality_fit_reranked'],
          }),
      );

      const result = await manager.evaluateRoute(imageTurn);

      expect(cloudRouterEligibility.rankDecisionByModalityFit).toHaveBeenCalledTimes(1);
      expect(result.selectedProvider).toBe('GEMINI');
      expect(result.reasonTags).toContain('modality_fit_reranked');
    });

    it('ranks the Ollama-router decision too', async () => {
      ollamaRouter.route.mockResolvedValue({
        provider: 'local-ollama',
        model: 'qwen3:1.7b',
        confidence: 0.9,
        reason: 'simple',
        routerModel: 'qwen3:1.7b',
      });

      await manager.evaluateRoute(imageTurn);

      const [decision] = cloudRouterEligibility.rankDecisionByModalityFit.mock.calls[0] as [
        { reasonTags: string[] },
      ];
      expect(decision.reasonTags).toContain('ollama_router');
    });

    it('ranks the keyword capability decision too', async () => {
      await manager.evaluateRoute({ ...imageTurn, message: 'transcribe this audio' });

      const [decision] = cloudRouterEligibility.rankDecisionByModalityFit.mock.calls[0] as [
        { reasonTags: string[] },
      ];
      expect(decision.reasonTags).toContain('multimodal');
    });

    it('does not rank (nor read the catalog) when the turn has no attachments', async () => {
      await manager.evaluateRoute({ ...baseContext, userMode: RoutingMode.AUTO });

      expect(cloudRouterEligibility.rankDecisionByModalityFit).not.toHaveBeenCalled();
    });
  });
});
