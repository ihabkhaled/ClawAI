// Compare (and every other surface sharing the gateway, rule 59) must pick the CURRENT turn's language for a
// linked-media answer, never a stale majority from earlier in the thread (bug logged 2026-12-04).
import { vi } from 'vitest';

import { type ChatMessage, type ChatThread } from '../../../../generated/prisma';
import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { MediaLinkOrigin } from '../../../../common/enums/media-link-origin.enum';
import type { StoredMediaLink } from '../../types/media-link-turn.types';
import { ChatContextGatewayManager } from '../chat-context-gateway.manager';
import { ContextAssemblyManager } from '../context-assembly.manager';
import { ContextComposerManager } from '../context-composer.manager';
import { CrossThreadRetrievalManager } from '../cross-thread-retrieval.manager';
import { runWithAppLanguage } from '../../utilities/app-language.utility';
import { injectResearchEvidenceIntoContext } from '../../utilities/research-prompt.utility';

const { appConfigGet, httpRequest } = vi.hoisted(() => ({
  appConfigGet: vi.fn(),
  httpRequest: vi.fn(),
}));

vi.mock('../../../../common/utilities', () => ({
  buildInterServiceAuthHeader: vi.fn(() => 'Service t'),
  httpRequest,
  mapResearchModeToWorkflow: vi.fn(),
  runResearch: vi.fn(),
}));
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

const PAGE = 'https://video.example.test/watch?v=1';

const link = (overrides: Partial<StoredMediaLink> = {}): StoredMediaLink => ({
  url: PAGE,
  origin: MediaLinkOrigin.PASTED,
  platform: 'youtube',
  canonicalUrl: PAGE,
  title: 'Launch day',
  description: 'We launch.',
  uploader: 'Acme',
  durationSeconds: 120,
  captionLanguage: 'en',
  captionSource: 'MANUAL',
  transcript: [{ startMs: 5_000, text: 'the rocket lifts off' }],
  ...overrides,
});

const turn = (id: string, role: string, content: string, metadata: unknown = null): ChatMessage =>
  ({
    id,
    threadId: 'thread-1',
    role,
    content,
    metadata,
    createdAt: new Date(Date.UTC(2026, 11, 5)),
  }) as unknown as ChatMessage;

/** Minimal `ChatThread` row: no model window override, no privacy switches set, as `extractThreadSettings` reads it. */
const THREAD = {
  id: 'thread-1',
  systemPrompt: null,
  temperature: null,
  maxTokens: null,
  judgeModel: null,
  useCrossThreadContext: false,
  useMemory: true,
  useContext: true,
  criticEnabled: false,
  criticModel: null,
  qualityThreshold: null,
  maxReRouteAttempts: null,
  contextPackIds: [],
} as unknown as ChatThread;

/** Nothing retrieved from other conversations, unless a test says otherwise. */
const noOtherChats = (): unknown =>
  new CrossThreadRetrievalManager({
    findBranchRoot: async () => Promise.resolve(null),
    findCandidateThreads: async () => Promise.resolve([]),
    findMessagesForThreads: async () => Promise.resolve([]),
  } as never);

function buildGateway(
  messages: ChatMessage[],
  crossThread: unknown = noOtherChats(),
): {
  gateway: ChatContextGatewayManager;
  contextAssemblyManager: ContextAssemblyManager;
} {
  const contextAssemblyManager = new ContextAssemblyManager(
    new ContextComposerManager(),
    crossThread as never,
    { needsWeb: async () => ({ needsWeb: false, reason: 'test' }) } as never,
    { hasResearchAccess: async () => true } as never,
  );
  // Newest-first, as the repository returns rows; the gateway reverses it back to chronological order.
  const newestFirst = [...messages].reverse();
  const gateway = new ChatContextGatewayManager(
    {
      findRecentByThreadId: async () => newestFirst,
      findById: async () => messages.at(-1) ?? null,
      updateMetadata: async () => Promise.resolve(),
    } as never,
    { findById: async () => THREAD } as never,
    contextAssemblyManager,
    { findContextWindowTokens: async () => 200_000 } as never,
    // No MediaLinkManager: the turn's link is already prepared (metadata.mediaLinks set), matching a
    // regenerate/retry read; `withLinksRead` then leaves the stored metadata untouched (gateway §1).
    undefined,
  );
  return { gateway, contextAssemblyManager };
}

describe('Compare reads the current turn language, not the thread majority (rule 59 parity)', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
    });
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { memories: [], packs: [] } });
  });

  it('answers an English link pasted into an Arabic thread in English, on the Compare surface', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'السلام عليكم، ممكن تساعدني في شيء؟'),
      turn('m2', 'ASSISTANT', 'بالتأكيد، تحت أمرك.'),
      turn('m3', 'USER', 'عايز أفهم إيه المشكلة في الكود ده؟'),
      turn('m4', 'ASSISTANT', 'ممكن توضح أكتر؟'),
      turn('m5', 'USER', `What is this video about? ${PAGE}`, { mediaLinks: [link()] }),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });

    expect(bundle.context.linkedLanguageNote?.messageId).toBe('m5');

    const messages = contextAssemblyManager.buildChatMessages(bundle.context);
    // eslint-disable-next-line unicorn/prefer-array-find -- findLast needs an ES2023 lib target, not set here
    const lastUser = String(messages.filter((m) => m.role === 'user').at(-1)?.content);

    expect(lastUser).toContain('reply in the language of these words of the user');
    expect(lastUser).toContain('What is this video about?');
    expect(lastUser).not.toContain('السلام');
  });

  it('answers a non-English link pasted into an English thread in that language, on the Compare surface', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'Hello, can you help me with something?'),
      turn('m2', 'ASSISTANT', 'Sure, go ahead.'),
      turn('m3', 'USER', `عن ماذا يتحدث هذا الفيديو؟ ${PAGE}`, { mediaLinks: [link()] }),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });

    expect(bundle.context.linkedLanguageNote?.messageId).toBe('m3');

    const messages = contextAssemblyManager.buildChatMessages(bundle.context);
    // eslint-disable-next-line unicorn/prefer-array-find -- findLast needs an ES2023 lib target, not set here
    const lastUser = String(messages.filter((m) => m.role === 'user').at(-1)?.content);

    expect(lastUser).toContain('reply in the language of these words of the user');
    expect(lastUser).toContain('عن ماذا يتحدث هذا الفيديو؟');
  });
});

// A plain web article is never a "platform link" MediaLinkManager describes (that is YouTube/TikTok/social posts,
// ADR-271) — it reaches a lane only as web-RESEARCH evidence, through ResearchEnricherManager +
// `injectResearchEvidenceIntoContext`, exactly as `ParallelExecutionManager.applyResearchEnrichment` calls it for
// Compare before fan-out. Until this fix that path set no language note at all, so a crawled English article in an
// Arabic thread had nothing to stop the model defaulting to the thread's dominant language.
describe('Compare reads the current turn language for a crawled article, not only a platform link', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
    });
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { memories: [], packs: [] } });
  });

  const ARTICLE = 'https://news.example.test/launch-coverage';
  const evidenceBlock = `<web_source n="1" url="${ARTICLE}" title="Launch coverage">The rocket lifted off.</web_source>`;

  it('answers an English article link pasted into an Arabic thread in English', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'السلام عليكم، ممكن تساعدني في شيء؟'),
      turn('m2', 'ASSISTANT', 'بالتأكيد، تحت أمرك.'),
      turn('m3', 'USER', 'عايز أفهم إيه المشكلة في الكود ده؟'),
      turn('m4', 'ASSISTANT', 'ممكن توضح أكتر؟'),
      turn('m5', 'USER', `What does this article say? ${ARTICLE}`),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    // Compare's own enricher runs AFTER the gateway returns (`applyResearchEnrichment`), never through
    // `mediaLinkEvidence` — this is the exact merge `ParallelExecutionManager` performs before fan-out.
    const enriched = injectResearchEvidenceIntoContext(bundle.context, evidenceBlock);

    expect(enriched.linkedLanguageNote?.messageId).toBe('m5');

    const messages = contextAssemblyManager.buildChatMessages(enriched);
    const system = String(messages[0]?.content);
    // eslint-disable-next-line unicorn/prefer-array-find -- findLast needs an ES2023 lib target, not set here
    const lastUser = String(messages.filter((m) => m.role === 'user').at(-1)?.content);

    expect(system).toContain('ANSWER LANGUAGE:');
    expect(lastUser).toContain('reply in the language of these words of the user');
    expect(lastUser).toContain('What does this article say?');
    expect(lastUser).not.toContain('السلام');
  });

  it('answers a non-English article link pasted into an English thread in that language', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'Hello, can you help me with something?'),
      turn('m2', 'ASSISTANT', 'Sure, go ahead.'),
      turn('m3', 'USER', `عن ماذا تتحدث هذه المقالة؟ ${ARTICLE}`),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    const enriched = injectResearchEvidenceIntoContext(bundle.context, evidenceBlock);

    expect(enriched.linkedLanguageNote?.messageId).toBe('m3');

    const messages = contextAssemblyManager.buildChatMessages(enriched);
    // eslint-disable-next-line unicorn/prefer-array-find -- findLast needs an ES2023 lib target, not set here
    const lastUser = String(messages.filter((m) => m.role === 'user').at(-1)?.content);

    expect(lastUser).toContain('reply in the language of these words of the user');
    expect(lastUser).toContain('عن ماذا تتحدث هذه المقالة؟');
  });

  it("keeps an ordinary chat's web sources from deciding the language", async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'wie viel kostet netflix'),
      turn('m2', 'ASSISTANT', 'Netflix kostet in Deutschland 6,99 Euro.'),
      turn('m3', 'USER', 'ok and hbo max?'),
    ]);
    const { context } = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    const source = {
      url: 'https://example.test/preise',
      title: 'HBO Max Preise',
      snippet: 'Das Abo kostet 5,99 Euro im Monat.',
      extractedText: 'Das Abo kostet 5,99 Euro im Monat.',
    };
    const searched = {
      ...context,
      researchRequested: true,
      researchEvidence: [source] as unknown as typeof context.researchEvidence,
    };

    const messages = contextAssemblyManager.buildChatMessages(searched);
    const lastUser = String(messages.at(-1)?.content);

    expect(String(messages[0]?.content)).toContain('5,99 Euro');
    expect(lastUser).toMatch(/Write the whole answer in English, [^\n]+$/u);
  });

  it('does not override a language note the turn already earned from a linked video', async () => {
    const { gateway } = buildGateway([
      turn('m1', 'USER', `What is this video about? ${PAGE}`, { mediaLinks: [link()] }),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    const before = bundle.context.linkedLanguageNote;
    const enriched = injectResearchEvidenceIntoContext(bundle.context, evidenceBlock);

    expect(enriched.linkedLanguageNote).toEqual(before);
  });
});

describe('Compare answers a plain question in its own language when an older chat is quoted to it', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
    });
    httpRequest.mockResolvedValue({ ok: true, status: 200, data: { memories: [], packs: [] } });
  });

  const olderArabicChat = {
    retrieve: async () =>
      Promise.resolve({
        selections: [
          {
            threadId: 'thread-old',
            threadTitle: 'الصواريخ',
            role: 'USER',
            content: 'كيف يعمل محرك الصاروخ؟',
          },
        ],
        estimatedTokens: 20,
      }),
  };

  it('puts the language rule after the excerpt and on the turn itself (no link, no research)', async () => {
    const { gateway, contextAssemblyManager } = buildGateway(
      [turn('m1', 'USER', 'How does a rocket engine work?')],
      olderArabicChat,
    );

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    const messages = contextAssemblyManager.buildChatMessages(bundle.context);
    const system = String(messages[0]?.content);
    // eslint-disable-next-line unicorn/prefer-array-find -- findLast needs an ES2023 lib target, not set here
    const lastUser = String(messages.filter((m) => m.role === 'user').at(-1)?.content);

    expect(system.indexOf('ANSWER LANGUAGE:')).toBeGreaterThan(
      system.indexOf('كيف يعمل محرك الصاروخ؟'),
    );
    expect(lastUser).toContain('reply in the language of these words of the user');
    expect(lastUser).toContain('How does a rocket engine work?');

    const prompt = contextAssemblyManager.buildPromptString(bundle.context);
    expect(prompt.indexOf('ANSWER LANGUAGE:')).toBeGreaterThan(
      prompt.indexOf('كيف يعمل محرك الصاروخ؟'),
    );
  });

  it('still names the language on the turn, without the system rule, when no older chat is quoted', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'How does a rocket engine work?'),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    const prompt = contextAssemblyManager.buildPromptString(bundle.context);

    expect(prompt).not.toContain('ANSWER LANGUAGE:');
    expect(bundle.context.linkedLanguageNote?.messageId).toBe('m1');
  });

  // Live site, 2026-12-23: this English message was answered in Arabic, with no link, memory or older chat involved.
  it('answers an English message after Arabic turns in English', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([
      turn('m1', 'USER', 'كام سعر تخزين 5 تيرا على جوجل كلاود في الشهر؟'),
      turn('m2', 'ASSISTANT', 'السعر حوالي 100 دولار في الشهر.'),
      turn('m3', 'USER', 'no they could be less, 1 TB', { appLanguage: 'ar' }),
    ]);

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });
    const messages = contextAssemblyManager.buildChatMessages(bundle.context);
    // eslint-disable-next-line unicorn/prefer-array-find -- findLast needs an ES2023 lib target, not set here
    const lastUser = String(messages.filter((m) => m.role === 'user').at(-1)?.content);

    expect(lastUser).toContain('these words of the user: "no they could be less, 1 TB"');
    expect(lastUser).toContain('also when earlier messages');
    expect(lastUser).toContain('such as ok), reply in Arabic.');
    expect(lastUser).not.toContain('{FALLBACK}');
  });

  // Most modes answer inside the request and store no language with the message.
  it('falls back to the language of the page when the message carries none', async () => {
    const { gateway, contextAssemblyManager } = buildGateway([turn('m1', 'USER', 'iphone 18')]);

    const bundle = await runWithAppLanguage('ja', () =>
      gateway.build({ userId: 'user-1', threadId: 'thread-1', surface: ChatSurface.COMPARE }),
    );

    expect(JSON.stringify(contextAssemblyManager.buildChatMessages(bundle.context))).toContain(
      'not written by the user: reply in Japanese.',
    );
  });
});
