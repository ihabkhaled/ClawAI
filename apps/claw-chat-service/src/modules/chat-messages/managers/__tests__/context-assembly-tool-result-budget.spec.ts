import { vi } from 'vitest';
import { ContextAssemblyManager } from '../context-assembly.manager';
import { ContextComposerManager } from '../context-composer.manager';
import { CrossThreadRetrievalManager } from '../cross-thread-retrieval.manager';
import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import type { RuntimeResultDto } from '../../dto/runtime-v2.dto';
import { buildRuntimeV2ToolResultRecord } from '../../utilities/runtime-v2-transcript.utility';
import type { OpenAiChatMessage } from '../../types/execution.types';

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

// Rule 76: a coding run's stored tool results are bounded by
// chat.agentToolResultsWindowPercent of the model's input room and by
// chat.agentToolResultsMaxTokens, whichever is smaller. These tests pin the
// assemble() path (withinToolResultBudget), not just the utility, so a bug
// that skipped the wiring would show up here.
const HASH = `sha256:${'9'.repeat(64)}`;
const MAX_RESULT_CHARACTERS = chatSettingsRegistry.settings.agentToolResultMaxChars.default;
/** Only a tool-result record carries the path of the file the run was working on. */
const TOOL_RESULT_MARKER = 'apps/claw-chat-service/src/main.ts';

function readResult(content: string): RuntimeResultDto['result'] {
  return {
    status: 'succeeded',
    structured: {
      path: 'apps/claw-chat-service/src/main.ts',
      hash: HASH,
      byteLength: content.length,
      lineCount: content.split('\n').length,
      content,
    },
  } as unknown as RuntimeResultDto['result'];
}

function toolResultContent(size: number): string {
  return buildRuntimeV2ToolResultRecord(readResult('y'.repeat(size)), MAX_RESULT_CHARACTERS);
}

/** The marker `buildRuntimeV2ToolResultRecord` leaves in a clipped string. */
const TRANSCRIPT_NOTICE = '…[';

/**
 * A window small enough that chat.agentToolResultsWindowPercent of its input
 * room is far below the four stored records below, so the budget (not the
 * store-time cap) is what shortens them.
 */
const SMALL_WINDOW_TOKENS = 16_000;

function toolResult(id: string, size: number): ChatMessage {
  return {
    id,
    threadId: 't1',
    role: MessageRole.TOOL,
    content: toolResultContent(size),
    metadata: { runtimeV2: { kind: 'tool-result' } },
    createdAt: new Date(Date.UTC(2026, 11, 29, 0, 0, 0)),
  } as unknown as ChatMessage;
}

function userMessage(id: string, content: string): ChatMessage {
  return {
    id,
    threadId: 't1',
    role: MessageRole.USER,
    content,
    metadata: null,
    createdAt: new Date(Date.UTC(2026, 11, 29, 1, 0, 0)),
  } as unknown as ChatMessage;
}

function manager(): ContextAssemblyManager {
  return new ContextAssemblyManager(
    new ContextComposerManager(),
    new CrossThreadRetrievalManager({
      findBranchRoot: async () => Promise.resolve(null),
      findCandidateThreads: async () => Promise.resolve([]),
      findMessagesForThreads: async () => Promise.resolve([]),
    } as never),
    { needsWeb: async () => ({ needsWeb: false, reason: 'test' }) } as never,
    { hasResearchAccess: async () => true } as never,
  );
}

/** The tool-result rows in the order the model receives them. */
function toolRowsInPrompt(messages: readonly OpenAiChatMessage[]): string[] {
  // A stored tool result is replayed as a `user` turn (mapRole), so pick the
  // rows out by the record they carry, not by the replayed role.
  return messages
    .map((message) =>
      typeof message.content === 'string' ? message.content : JSON.stringify(message.content),
    )
    .filter((content) => content.includes(TOOL_RESULT_MARKER));
}

describe('ContextAssemblyManager bounds stored tool results', () => {
  beforeEach(() => {
    appConfigGet.mockReturnValue({
      FILE_SERVICE_URL: 'http://file',
      MEMORY_SERVICE_URL: 'http://memory',
      WORKSPACE_SERVICE_URL: 'http://workspace',
      RESEARCH_SERVICE_URL: 'http://research',
      INTER_SERVICE_AUTH_TOKEN: 'test-token',
      PUBLIC_SITE_URL: 'https://claw-ai.co',
    });
    // No memories, no packs, no files, no research: only the thread.
    httpRequest.mockImplementation(({ url }: { url: string }) =>
      url.includes('/ingestion-state')
        ? Promise.resolve({ ok: true, status: 200, data: { status: 'READY' } })
        : Promise.resolve({ ok: true, status: 200, data: [] }),
    );
  });

  // No settings reader is passed, so the registry defaults apply and a large
  // window leaves ample room: every stored result reaches the model unchanged.
  it('passes several small tool results through unchanged on a large window', async () => {
    const rows = [toolResult('r1', 800), toolResult('r2', 1_200), toolResult('r3', 2_400)];
    const context = await manager().assemble(
      'u1',
      [userMessage('u0', 'read three files'), ...rows, userMessage('u9', 'now summarise')],
      { contextWindowTokens: 200_000, maxTokens: 2_048 } as never,
    );

    const inPrompt = toolRowsInPrompt(manager().buildChatMessages(context));
    expect(inPrompt).toHaveLength(3);
    for (const [index, content] of inPrompt.entries()) {
      // Every record survives the prompt whole, byte for byte.
      expect(content.length).toBe((rows[index]?.content ?? '').length);
      expect(content).toContain(HASH);
      expect(content).not.toContain('shortened to fit the model');
    }
  });

  // The window is deliberately small: 40% of its input room is well under the
  // four stored records, so withinToolResultBudget has to shorten them. The
  // newest must arrive whole; the two oldest must be genuinely clipped (not
  // merely carrying the store-time cap marker) and still name the hash `patch`
  // needs.
  it('clips the older large results, keeps the newest whole and the hash intact', async () => {
    const rows = [
      toolResult('r1', 16_000),
      toolResult('r2', 16_000),
      toolResult('r3', 16_000),
      toolResult('r4', 16_000),
    ];
    const context = await manager().assemble(
      'u1',
      [...rows, userMessage('u9', 'where did we get to?')],
      { contextWindowTokens: SMALL_WINDOW_TOKENS, maxTokens: 1_024 } as never,
    );

    const inPrompt = toolRowsInPrompt(manager().buildChatMessages(context));
    expect(inPrompt).toHaveLength(4);
    const stored = rows.map((row) => row.content);
    // The newest stored result arrives whole: the budget spends its share on
    // the older rows and keeps the latest one intact.
    expect(inPrompt[3]).toBe(toolResultContent(16_000));
    expect(inPrompt[3]?.length).toBe(stored[3]?.length);
    // The two oldest were really shortened by withinToolResultBudget — each is
    // strictly shorter than what is stored — yet each still names its hash so a
    // `patch` can still be applied.
    for (const index of [0, 1]) {
      const content = inPrompt[index] ?? '';
      const original = stored[index] ?? '';
      expect(content.length).toBeLessThan(original.length);
      expect(content).toContain(TRANSCRIPT_NOTICE);
      expect(content).toContain(HASH);
    }
  });
});
