import { describe, expect, it, vi } from 'vitest';

import { NarrationKind } from '../../../../common/enums/narration-kind.enum';
import type { ChatExecutionManager } from '../chat-execution.manager';
import type { ChatStreamService } from '../../services/chat-stream.service';
import type { ResearchGateService } from '../../services/research-gate.service';
import type { NarrationService } from '../../services/narration.service';
import type { AssembledContext } from '../../types/context.types';
import type { MessageRoutedData } from '../../types/execution.types';
import { LongInputReaderManager } from '../long-input-reader.manager';

const PAYLOAD = {
  messageId: 'msg-1',
  threadId: 'thread-1',
  selectedProvider: 'OLLAMA_CLOUD',
  selectedModel: 'small',
  routingMode: 'AUTO',
} as MessageRoutedData;

function contextWith(text: string): AssembledContext {
  return {
    userId: 'u1',
    systemPrompt: null,
    threadMessages: [{ id: 'msg-1', role: 'USER', content: 'List every claim', metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [{ id: 'f1', filename: 'big.txt', mimeType: 'text/plain', extractedText: 'cut' }],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    tokenBudget: 1000,
    oversizedFiles: [{ fileId: 'f1', filename: 'big.txt', text }],
  } as unknown as AssembledContext;
}

function build(
  reply: (prompt: string) => string | Error,
  eachPart = false,
): {
  manager: LongInputReaderManager;
  calls: string[];
  narration: { append: ReturnType<typeof vi.fn> };
  deltas: string[];
} {
  const calls: string[] = [];
  const execution = {
    callProvider: vi.fn(async (_p: string, _m: string, context: AssembledContext) => {
      const prompt = String(context.threadMessages[0]?.content ?? '');
      calls.push(prompt);
      // A continuation call carries the partial result as its second turn.
      const answer = reply(context.threadMessages.length > 1 ? 'CONTINUE' : prompt);
      if (answer instanceof Error) throw answer;
      const cut = answer.endsWith('…');
      return {
        content: cut ? answer.slice(0, -1) : answer,
        provider: 'x',
        model: 'y',
        latencyMs: 1,
        usedFallback: false,
        finishReason: cut ? 'length' : 'stop',
      };
    }),
  } as unknown as ChatExecutionManager;
  const narration = { append: vi.fn().mockResolvedValue(undefined) };
  const gate = {
    askPlanner: vi.fn(async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      parse(JSON.stringify({ eachPart })),
    ),
  } as unknown as ResearchGateService;
  const deltas: string[] = [];
  const stream = {
    emitContentDelta: vi.fn((_thread: string, input: { delta: string }) =>
      deltas.push(input.delta),
    ),
  } as unknown as ChatStreamService;
  return {
    manager: new LongInputReaderManager(
      execution,
      narration as unknown as NarrationService,
      gate,
      stream,
    ),
    calls,
    narration,
    deltas,
  };
}

// A 2,048-token window: parts are the 2,000-character minimum.
const SMALL_WINDOW = {
  contextWindowTokens: 2_048,
  provider: 'OLLAMA_CLOUD',
  maxTokens: 256,
} as never;

describe('LongInputReaderManager (ADR-231)', () => {
  it('reads every part with only the instruction as context and replaces the file with complete notes', async () => {
    const text = Array.from(
      { length: 60 },
      (_v, i) => `Claim ${String(i)}: the value is ${String(i * 7)}.`,
    ).join('\n\n');
    const { manager, calls, narration } = build(
      (prompt) => `notes of ${prompt.includes('part="1 of') ? 'first' : 'other'}`,
    );

    const { context } = await manager.readAll({
      context: contextWith(text.repeat(4)),
      payload: PAYLOAD,
      threadSettings: SMALL_WINDOW,
      request: 'List every claim',
    });

    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((prompt) => prompt.includes('<document_part'))).toBe(true);
    const notes = context.fileContents[0]?.extractedText ?? '';
    expect(notes).toContain(`--- Part 1 of ${String(calls.length)} ---\nnotes of first`);
    expect(notes.startsWith('The whole of "big.txt" was read in')).toBe(true);
    expect(context.oversizedFiles).toEqual([]);
    const kinds = narration.append.mock.calls.map(
      (args: unknown[]) => (args[1] as { kind: string }).kind,
    );
    expect(kinds.every((kind) => kind === NarrationKind.LONG_INPUT)).toBe(true);
    expect(kinds.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps a failed part as a visible gap instead of dropping it', async () => {
    const text = `${'alpha '.repeat(400)}\n\n${'beta '.repeat(400)}`;
    let n = 0;
    const { manager } = build(() => (++n === 1 ? new Error('provider down') : 'fine'));

    const { context } = await manager.readAll({
      context: contextWith(text),
      payload: PAYLOAD,
      threadSettings: SMALL_WINDOW,
      request: 'summarise',
    });

    expect(context.fileContents[0]?.extractedText).toContain('could not be read');
  });

  it('changes nothing when every file fitted', async () => {
    const { manager, calls } = build(() => 'x');
    const base = { ...contextWith('small'), oversizedFiles: [] } as AssembledContext;
    const result = await manager.readAll({
      context: base,
      payload: PAYLOAD,
      threadSettings: SMALL_WINDOW,
      request: 'q',
    });
    expect(result.context).toBe(base);
    expect(result.answer).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('carries a whole-document request out on every part and streams the joined answer in order', async () => {
    const text = Array.from({ length: 40 }, (_v, i) => `سطر رقم ${String(i)} من الوثيقة.`).join(
      '\n\n',
    );
    const { manager, calls, deltas } = build((prompt) => {
      const part = /part="(\d+) of/u.exec(prompt)?.[1] ?? '?';
      return `translated part ${part}`;
    }, true);

    const result = await manager.readAll({
      context: contextWith(text.repeat(8)),
      payload: PAYLOAD,
      threadSettings: SMALL_WINDOW,
      request: 'Translate the whole document into English',
    });

    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((prompt) => prompt.includes('Carry out the user request'))).toBe(true);
    const answer = result.answer?.content ?? '';
    const expected = calls.map((_c, i) => `translated part ${String(i + 1)}`).join('\n\n');
    expect(answer).toBe(expected);
    expect(deltas.join('')).toBe(expected);
    expect(result.answer?.finishReason).toBe('stop');
  });

  it('continues a part whose result the output limit cut, until it ends', async () => {
    const text = `${'kappa '.repeat(300)}`;
    const { manager, calls } = build(
      (prompt) => (prompt === 'CONTINUE' ? 'second half.' : 'first half …'),
      true,
    );

    const result = await manager.readAll({
      context: contextWith(text),
      payload: PAYLOAD,
      threadSettings: SMALL_WINDOW,
      request: 'Rewrite it all',
    });

    expect(result.answer?.content).toBe('first half second half.');
    expect(calls).toHaveLength(2);
  });

  it('says so when a part-by-part answer could not take every part', async () => {
    const text = Array.from({ length: 40 }, (_v, i) => `Row ${String(i)} of the table.`).join(
      '\n\n',
    );
    const { manager, calls, deltas } = build(() => 'row done', true);

    const result = await manager.readFor({
      context: contextWith(text.repeat(8)),
      request: 'Translate every row',
      allowEachPart: true,
      target: {
        provider: 'OLLAMA_CLOUD',
        model: 'small',
        threadId: 'thread-1',
        requestKey: 'run:L0',
        threadSettings: SMALL_WINDOW,
        ledgerContext: 'COMPARE' as never,
        maxParts: 2,
        stream: { messageId: 'lane-1', laneId: 'lane-1' },
      },
    });

    expect(calls).toHaveLength(2);
    expect(result.answer?.content).toMatch(/Only 2 of \d+ parts were processed/u);
    expect(deltas.join('')).toBe(result.answer?.content);
  });
});

describe('LongInputReaderManager under the Stop key (ADR-231 amendment)', () => {
  it('a Stop ends the reading of normal chat: no further part, no answer, a cancelled turn', async () => {
    let controller: AbortController | undefined;
    const stops = {
      getController: () => {},
      register: () => (controller = new AbortController()),
      release: vi.fn(),
    };
    let reads = 0;
    const execution = {
      callProvider: vi.fn(async () => {
        reads += 1;
        controller?.abort();
        return { content: 'n', provider: 'p', model: 'm', latencyMs: 1, usedFallback: false };
      }),
    } as unknown as ChatExecutionManager;
    const manager = new LongInputReaderManager(
      execution,
      { append: vi.fn().mockResolvedValue(undefined) } as unknown as NarrationService,
      { askPlanner: vi.fn(async () => false) } as unknown as ResearchGateService,
      { emitContentDelta: vi.fn() } as unknown as ChatStreamService,
      stops as never,
    );
    const text = Array.from({ length: 300 }, (_v, i) => `Claim ${String(i)} here.`).join('\n\n');

    const result = await manager.readAll({
      context: contextWith(text),
      payload: PAYLOAD,
      threadSettings: SMALL_WINDOW,
      request: 'List every claim',
    });

    // Parts already in flight (at most 3) finish; nothing after them is asked.
    expect(reads).toBeLessThanOrEqual(3);
    expect(result.answer).toMatchObject({ content: '', finishReason: 'cancelled' });
    expect(stops.release).toHaveBeenCalledWith('thread-1');
  });
});

describe('LongInputReaderManager shared notes (one model, one file, one request in a run)', () => {
  const text = Array.from({ length: 60 }, (_v, i) => `Claim ${String(i)} here.`).join('\n\n');
  const shared = {
    context: contextWith(text.repeat(4)),
    request: 'List every claim',
    allowEachPart: false,
    target: {
      provider: 'OLLAMA_CLOUD',
      model: 'small',
      threadId: 'thread-1',
      requestKey: 'run:lab',
      threadSettings: SMALL_WINDOW,
      ledgerContext: 'BEST_OF_N' as never,
      shareNotes: true,
    },
  };
  const notesOf = (result: { context: AssembledContext }): string =>
    result.context.fileContents[0]?.extractedText ?? '';

  it('reuses notes that were read whole: the second call makes no part call', async () => {
    const { manager, calls } = build(() => 'noted');

    const first = await manager.readFor(shared);
    const partCalls = calls.length;
    const second = await manager.readFor(shared);

    expect(calls).toHaveLength(partCalls);
    expect(notesOf(second)).toBe(notesOf(first));
  });

  it('forgets notes with a refused part: the next call reads the file again', async () => {
    let n = 0;
    const { manager, calls } = build(() => (++n === 2 ? new Error('402 no credit') : 'noted'));

    const first = await manager.readFor(shared);
    const partCalls = calls.length;
    const second = await manager.readFor(shared);
    const third = await manager.readFor(shared);

    expect(notesOf(first)).toContain('could not be read');
    expect(notesOf(second)).not.toContain('could not be read');
    // Read again once, then the whole notes are reused.
    expect(calls).toHaveLength(partCalls * 2);
    expect(notesOf(third)).toBe(notesOf(second));
  });

  it('forgets notes whose merge failed, though every part was read', async () => {
    let down = true;
    const { manager, calls } = build((prompt) => {
      if (prompt.includes('<document_part')) {
        return 'a long note '.repeat(250);
      }
      return down ? new Error('merge outage') : 'merged';
    });

    await manager.readFor(shared);
    const firstCalls = calls.length;
    down = false;
    await manager.readFor(shared);
    const secondCalls = calls.length;
    await manager.readFor(shared);

    expect(calls.slice(0, firstCalls).some((prompt) => !prompt.includes('<document_part'))).toBe(
      true,
    );
    expect(secondCalls).toBeGreaterThan(firstCalls);
    expect(calls).toHaveLength(secondCalls);
  });

  it('does not remember a verdict no judge gave: the next call asks again', async () => {
    const askPlanner = vi
      .fn()
      .mockRejectedValueOnce(new Error('judge outage'))
      .mockResolvedValue(false);
    const manager = new LongInputReaderManager(
      {
        callProvider: vi.fn(async () => ({
          content: 'noted',
          provider: 'p',
          model: 'm',
          latencyMs: 1,
          usedFallback: false,
        })),
      } as unknown as ChatExecutionManager,
      { append: vi.fn().mockResolvedValue(undefined) } as unknown as NarrationService,
      { askPlanner } as unknown as ResearchGateService,
      { emitContentDelta: vi.fn() } as unknown as ChatStreamService,
    );

    for (let call = 0; call < 3; call += 1) {
      await manager.readFor({ ...shared, allowEachPart: true });
    }

    expect(askPlanner).toHaveBeenCalledTimes(2);
  });
});

// ADR-312: a file request reads its oversized file through the file writer. Reading parts through
// the generator made one artefact per part.
describe('LongInputReaderManager on a turn that makes a file', () => {
  const run = async (writer: { provider: string; model: string } | undefined) => {
    const callProvider = vi.fn(async (_provider: string, _model: string) => ({
      content: 'noted',
      provider: 'p',
      model: 'm',
      latencyMs: 1,
      usedFallback: false,
    }));
    const askPlanner = vi.fn(async () => true);
    const manager = new LongInputReaderManager(
      {
        callProvider,
        textReaderFor: vi.fn(async () => writer),
      } as unknown as ChatExecutionManager,
      { append: vi.fn().mockResolvedValue(undefined) } as unknown as NarrationService,
      { askPlanner } as unknown as ResearchGateService,
      { emitContentDelta: vi.fn() } as unknown as ChatStreamService,
    );
    const context = contextWith(`${'alpha '.repeat(400)}\n\n${'beta '.repeat(400)}`);
    const result = await manager.readAll({
      context,
      payload: { ...PAYLOAD, selectedProvider: 'FILE_GENERATION' },
      threadSettings: SMALL_WINDOW,
      request: 'put every line in a txt file',
    });
    return { result, context, callProvider, askPlanner };
  };

  it('reads the parts with the writer and leaves the answer to the file step', async () => {
    const { result, callProvider, askPlanner } = await run({ provider: 'OPENAI', model: 'w' });

    expect(callProvider).toHaveBeenCalled();
    expect(callProvider.mock.calls.every((call) => call[0] === 'OPENAI')).toBe(true);
    expect(askPlanner).not.toHaveBeenCalled();
    expect(result.answer).toBeNull();
  });

  it('reads nothing when there is no writer', async () => {
    const { result, context, callProvider } = await run(undefined);

    expect(callProvider).not.toHaveBeenCalled();
    expect(result.context).toBe(context);
  });
});
