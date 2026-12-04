import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { BillingErrorCode, PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import { NarrationKind } from '../../../common/enums/narration-kind.enum';
import {
  LONG_INPUT_READ_WORKFLOW,
  LONG_OUTPUT_CONTINUE_NOTE,
} from '../constants/long-input.constants';
import { MEDIA_STOPPED_TEXT } from '../constants/media-tools.constants';
import {
  PAYG_CREDIT_ERROR_MESSAGES,
  PAYG_WORKFLOW_COMPARE_LANE,
} from '../constants/payg.constants';
import type { ModelContextWindowClient } from '../clients/model-context-window.client';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { EscalationChainManager } from '../managers/escalation-chain.manager';
import type { ChatExecutionManager } from '../managers/chat-execution.manager';
import { LongInputReaderManager } from '../managers/long-input-reader.manager';
import { LongOutputManager } from '../managers/long-output.manager';
import { MediaFinalStepManager } from '../managers/media-final-step.manager';
import { ModeExecutionGatewayManager } from '../managers/mode-execution-gateway.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { SurfaceLongIoManager } from '../managers/surface-long-io.manager';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { NarrationService } from '../services/narration.service';
import type { ResearchGateService } from '../services/research-gate.service';
import type { StreamCancellationService } from '../services/stream-cancellation.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { PaygCallOptions } from '../types/payg.types';

// "Read it all, write it all" on every chat surface (rule 59, ADR-231 amendment 2026-11-28). The reader, the
// continuer and each surface's manager are real; only the provider call, the model catalog, the narration, the
// stream and the Stop keys are faked. For each surface: (a) a file bigger than its model's window is read in parts,
// (b) a cut answer is continued, (c) a file that fits takes the old path, (d) every part is one metered
// callProvider call on the surface's ledger, (e) a Stop ends reading and continuation.

const SMALL = 'small-model';
const BIG = 'big-model';
const REQUEST = 'Summarise the whole document';
/** About 20,000 characters: far over a 2,048-token window's file share, well inside a 128k one. */
const WHOLE = Array.from(
  { length: 400 },
  (_v, i) => `Line ${String(i)} of the long document.`,
).join('\n\n');

type CallKind = 'read' | 'continue' | 'answer';

type Call = {
  via: 'callProvider' | 'stream';
  kind: CallKind;
  model: string;
  context: AssembledContext;
  ledger: TokenLedgerContext | undefined;
  payg: PaygCallOptions | undefined;
  laneId: string | undefined;
};

/** What the fake model answers; null keeps the default answer. The Stop keys let a call press Stop. */
type Script = (call: Call, index: number, stops: FakeStops) => Partial<LlmResponse> | null;

function kindOf(context: AssembledContext): CallKind {
  if (String(context.threadMessages[0]?.content ?? '').includes('<document_part')) {
    return 'read';
  }
  return context.threadMessages.at(-1)?.content === LONG_OUTPUT_CONTINUE_NOTE
    ? 'continue'
    : 'answer';
}

/** The Stop keys, as StreamCancellationService keeps them: a Stop aborts and forgets the controller. */
class FakeStops {
  private readonly controllers = new Map<string, AbortController>();
  register(key: string): AbortController {
    const controller = new AbortController();
    this.controllers.set(key, controller);
    return controller;
  }
  getController(key: string): AbortController | undefined {
    return this.controllers.get(key);
  }
  release(key: string): void {
    this.controllers.delete(key);
  }
  stop(key: string): void {
    this.controllers.get(key)?.abort();
    this.controllers.delete(key);
  }
}

const CREDIT_REFUSAL = PAYG_CREDIT_ERROR_MESSAGES[BillingErrorCode.PAYG_CREDIT_EXHAUSTED] ?? '';

const creditRefusal = (): BusinessException =>
  new BusinessException(
    CREDIT_REFUSAL,
    BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
    HttpStatus.PAYMENT_REQUIRED,
  );

/** What a reservation sets aside for the output it may get: the larger part of every hold, as on the real meter. */
const OUTPUT_RESERVE = 100_000;

const promptSize = (context: AssembledContext): number =>
  [
    ...context.threadMessages.map((m) => m.content),
    ...context.fileContents.map((f) => f.extractedText),
  ].join('').length;

const priceOf = (context: AssembledContext): number => promptSize(context) + OUTPUT_RESERVE;

/**
 * A pay-as-you-go balance, counted in prompt characters. A call reserves its worst case and settles at its prompt; a
 * settlement is capped at the hold, so what a call sends beyond a hold taken earlier is never billed.
 */
class FakeWallet {
  /** The answer calls: the hold each was settled against and what it was really sent. */
  readonly answers: Array<{ model: string; held: number; needed: number }> = [];
  constructor(public available: number) {}
  reserve(amount: number): void {
    if (amount > this.available) {
      throw creditRefusal();
    }
    this.available -= amount;
  }
  settle(held: number, used: number): void {
    this.available += held - Math.min(held, used);
  }
}

function harness(script: Script = () => null, eachPart = false, wallet?: FakeWallet) {
  const calls: Call[] = [];
  const stops = new FakeStops();
  const respond = (call: Call): LlmResponse => {
    calls.push(call);
    const scripted = script(call, calls.length - 1, stops);
    return {
      content: call.kind === 'read' ? 'notes' : `answer from ${call.model}`,
      provider: 'P',
      model: call.model,
      latencyMs: 1,
      usedFallback: false,
      finishReason: 'stop',
      ...scripted,
    };
  };
  const execution = {
    callProvider: vi.fn(
      async (
        _provider: string,
        model: string,
        context: AssembledContext,
        _start: number,
        _usedFallback: boolean,
        _settings: unknown,
        _routing: unknown,
        _options: unknown,
        ledger: TokenLedgerContext,
        payg: PaygCallOptions,
      ) => {
        wallet?.reserve(priceOf(context));
        wallet?.settle(priceOf(context), promptSize(context));
        return respond({
          via: 'callProvider',
          kind: kindOf(context),
          model,
          context,
          ledger,
          payg,
          laneId: undefined,
        });
      },
    ),
    streamModelForLane: vi.fn(
      async (
        _provider: string,
        model: string,
        context: AssembledContext,
        _start: number,
        _settings: unknown,
        streamContext: { laneId?: string },
        payg: PaygCallOptions,
      ) => {
        if (wallet !== undefined) {
          const passed = payg.hold as unknown as { amount: number } | undefined;
          const held = passed?.amount ?? priceOf(context);
          if (passed === undefined) {
            wallet.reserve(held);
          }
          wallet.answers.push({ model, held, needed: priceOf(context) });
          wallet.settle(held, promptSize(context));
        }
        return respond({
          via: 'stream',
          kind: kindOf(context),
          model,
          context,
          ledger: TokenLedgerContext.COMPARE,
          payg,
          laneId: streamContext.laneId,
        });
      },
    ),
    reserveCompareLane: vi.fn(async (args: { model: string; context: AssembledContext }) => {
      const amount = priceOf(args.context);
      wallet?.reserve(amount);
      return { id: `hold-${args.model}`, amount };
    }),
    releaseCompareLane: vi.fn(async (hold: { amount: number }) => {
      if (wallet !== undefined) {
        wallet.available += hold.amount;
      }
    }),
  };
  const narration = { append: vi.fn().mockResolvedValue(undefined) };
  const deltas: Array<{ delta: string; laneId?: string }> = [];
  const stream = {
    emitContentDelta: vi.fn((_thread: string, input: { delta: string; laneId?: string }) => {
      deltas.push(input);
    }),
    emitRequestAccepted: vi.fn(),
    emitProgressStage: vi.fn(),
    emitCompletion: vi.fn(),
    emitError: vi.fn(),
    emitOrchestrationStage: vi.fn(),
  };
  const gate = {
    askPlanner: vi.fn(async (_prompt: string, _tokens: number, parse: (raw: string) => unknown) =>
      parse(JSON.stringify({ eachPart })),
    ),
  };
  const windows = {
    findContextWindowTokens: vi.fn(async (_provider: string, model: string) =>
      model.startsWith('small') ? 2_048 : 128_000,
    ),
  };
  const cancellation = stops as unknown as StreamCancellationService;
  const executionManager = execution as unknown as ChatExecutionManager;
  const narrationService = narration as unknown as NarrationService;
  const reader = new LongInputReaderManager(
    executionManager,
    narrationService,
    gate as unknown as ResearchGateService,
    stream as unknown as ChatStreamService,
    cancellation,
  );
  const turns = new MediaFinalStepManager(executionManager, undefined, undefined, cancellation);
  const longIo = new SurfaceLongIoManager(
    reader,
    new LongOutputManager(executionManager, narrationService),
    windows as unknown as ModelContextWindowClient,
    cancellation,
    turns,
  );
  const reads = (model?: string): Call[] =>
    calls.filter((call) => call.kind === 'read' && (model === undefined || call.model === model));
  return {
    calls,
    reads,
    execution,
    executionManager,
    narration,
    deltas,
    stream,
    gate,
    windows,
    stops,
    turns,
    longIo,
  };
}

/** The shared context a surface gets from the gateway: the file fitted the shared window, so it is whole here. */
function sharedContext(text = WHOLE): AssembledContext {
  return {
    userId: 'u1',
    systemPrompt: null,
    threadMessages: [{ id: 'm1', threadId: 't1', role: 'USER', content: REQUEST, metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [
      { id: 'f1', filename: 'big.txt', mimeType: 'text/plain', content: null, extractedText: text },
    ],
    workspaceCitations: [],
    researchEvidence: [],
    researchRequested: false,
    requestedAttachmentCount: 1,
    pluginRefs: [{ pluginId: 'p1', name: 'Notes' }],
  } as unknown as AssembledContext;
}

const fileTextOf = (context: AssembledContext): string =>
  context.fileContents[0]?.extractedText ?? '';

const narrationKinds = (narration: { append: ReturnType<typeof vi.fn> }): string[] =>
  narration.append.mock.calls.map((args: unknown[]) => (args[1] as { kind: string }).kind);

beforeEach(() => {
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    OLLAMA_GENERATE_TIMEOUT_MS: 300_000,
    OLLAMA_SERVICE_URL: 'http://ollama',
  } as unknown as ReturnType<typeof AppConfig.get>);
});

async function runCompare(h: ReturnType<typeof harness>, models: string[], text = WHOLE) {
  const created: Array<{ model?: string; content: string; metadata?: unknown }> = [];
  let n = 0;
  const repository = {
    create: vi.fn(async (data: { content: string; model?: string; metadata?: unknown }) => {
      created.push(data);
      n += 1;
      return { id: n === 1 ? 'group-1' : `msg-${String(n)}` };
    }),
  };
  const finished = new Promise<void>((resolve) => {
    h.stream.emitCompletion.mockImplementation(() => resolve());
  });
  const manager = new ParallelExecutionManager(
    h.executionManager,
    {
      build: vi.fn(async () => ({ context: sharedContext(text), threadSettings: undefined })),
      withSearchLinks: vi.fn(async (request: { context: unknown }) => request.context),
    } as never,
    { judge: vi.fn() } as never,
    repository as never,
    h.stream as never,
    { enrich: vi.fn() } as never,
    { recordDeliveries: vi.fn() } as never,
    undefined,
    h.longIo,
  );
  await manager.executeParallel(
    'u1',
    't1',
    REQUEST,
    models.map((model) => ({ provider: 'OLLAMA_CLOUD', model })),
    { enabled: false, model: null },
    { enabled: false, model: null },
  );
  await finished;
  return created.slice(1);
}

describe('Compare lanes', () => {
  it('reads the file only for the lane that cannot hold it, metered on the compare ledger, and only the lane that fits keeps its up-front hold', async () => {
    const h = harness();

    const stored = await runCompare(h, [SMALL, BIG]);

    expect(h.reads(SMALL).length).toBeGreaterThan(1);
    expect(h.reads(BIG)).toHaveLength(0);
    for (const read of h.reads()) {
      expect(read.via).toBe('callProvider');
      expect(read.ledger).toBe(TokenLedgerContext.COMPARE);
      expect(read.payg?.workflow).toBe(LONG_INPUT_READ_WORKFLOW);
      expect(read.payg?.requestId).toMatch(/^group-1:L0:read:f1:\d+$/u);
      expect(read.payg?.hold).toBeUndefined();
      // A part call carries the instruction only: no @mentioned tool runs per part, no "file not opened" line.
      expect(read.context.pluginRefs).toBeUndefined();
      expect(read.context.requestedAttachmentCount).toBeUndefined();
    }
    expect(new Set(h.reads().map((read) => read.payg?.requestId)).size).toBe(h.reads().length);
    const answers = h.calls.filter((call) => call.via === 'stream');
    const small = answers.find((call) => call.model === SMALL);
    const big = answers.find((call) => call.model === BIG);
    expect(fileTextOf(small?.context ?? sharedContext(''))).toContain('The whole of "big.txt"');
    expect(fileTextOf(big?.context ?? sharedContext(''))).toBe(WHOLE);
    const holds = h.execution.reserveCompareLane.mock.calls.map(
      (args: unknown[]) => args[0] as { model: string; context: AssembledContext },
    );
    expect(fileTextOf(holds[0]?.context ?? sharedContext('')).length).toBeLessThan(WHOLE.length);
    expect(fileTextOf(holds[1]?.context ?? sharedContext(''))).toBe(WHOLE);
    // The reading lane's hold goes back before its first part, and its answer reserves for itself.
    expect(h.execution.releaseCompareLane.mock.calls).toEqual([
      [expect.objectContaining({ id: `hold-${SMALL}` })],
    ]);
    expect(h.execution.releaseCompareLane.mock.invocationCallOrder[0] ?? Infinity).toBeLessThan(
      h.execution.callProvider.mock.invocationCallOrder[0] ?? 0,
    );
    expect(small?.payg?.hold).toBeUndefined();
    expect(big?.payg?.hold).toMatchObject({ id: `hold-${BIG}` });
    expect(stored.map((message) => message.content)).toEqual([
      `answer from ${SMALL}`,
      `answer from ${BIG}`,
    ]);
    const lines = h.narration.append.mock.calls.map(
      (args: unknown[]) => args[1] as { kind: string; lane?: { model: string }; params: object },
    );
    expect(lines.every((line) => line.kind === NarrationKind.LONG_INPUT)).toBe(true);
    expect(lines.every((line) => line.lane?.model === SMALL)).toBe(true);
    expect(lines[0]?.params).toMatchObject({ model: SMALL, done: 0 });
  });

  it('continues a cut lane answer on the same lane, with its own hold, and stores it whole', async () => {
    const h = harness((call) => {
      if (call.kind === 'answer' && call.model === BIG) {
        return { content: 'first half ', finishReason: 'length' };
      }
      return call.kind === 'continue' ? { content: 'second half.' } : null;
    });

    const stored = await runCompare(h, [BIG], 'a short file');

    const streamed = h.calls.filter((call) => call.via === 'stream');
    expect(streamed.map((call) => call.kind)).toEqual(['answer', 'continue']);
    expect(new Set(streamed.map((call) => call.laneId))).toEqual(
      new Set([`group-1:OLLAMA_CLOUD:${BIG}`]),
    );
    expect(streamed[1]?.payg).toEqual({
      surface: PaygSurface.COMPARE,
      workflow: PAYG_WORKFLOW_COMPARE_LANE,
      threadId: 't1',
    });
    expect(stored[0]?.content).toBe('first half second half.');
    expect(narrationKinds(h.narration)).toEqual([NarrationKind.LONG_OUTPUT]);
  });

  it('takes the old path when every file fits every lane', async () => {
    const h = harness();

    await runCompare(h, [BIG, `${BIG}-2`]);

    expect(h.reads()).toHaveLength(0);
    expect(h.calls.every((call) => call.via === 'stream' && call.kind === 'answer')).toBe(true);
    expect(h.calls.every((call) => fileTextOf(call.context) === WHOLE)).toBe(true);
    expect(h.calls.every((call) => call.payg?.hold !== undefined)).toBe(true);
    expect(h.execution.releaseCompareLane).not.toHaveBeenCalled();
    expect(h.narration.append).not.toHaveBeenCalled();
  });

  it('carries a whole-document request out part by part on the lane and hands the lane hold back unused', async () => {
    const h = harness((call) => (call.kind === 'read' ? { content: 'part done' } : null), true);

    const stored = await runCompare(h, [SMALL]);

    expect(h.calls.every((call) => call.via === 'callProvider')).toBe(true);
    expect(h.execution.releaseCompareLane).toHaveBeenCalledWith(
      expect.objectContaining({ id: `hold-${SMALL}` }),
    );
    expect(stored[0]?.content.startsWith('part done')).toBe(true);
    expect(h.deltas.length).toBeGreaterThan(0);
    expect(h.deltas.every((delta) => delta.laneId === `group-1:OLLAMA_CLOUD:${SMALL}`)).toBe(true);
  });

  it('a Stop ends the lane reading, makes no answer call and releases the lane hold', async () => {
    const h = harness((call, _index, stops) => {
      if (call.kind === 'read') stops.stop('t1');
      return null;
    });

    const stored = await runCompare(h, [SMALL]);

    // Three parts may already be in flight; nothing after them is read.
    expect(h.reads().length).toBeLessThanOrEqual(3);
    expect(h.execution.streamModelForLane).not.toHaveBeenCalled();
    expect(h.execution.releaseCompareLane).toHaveBeenCalledTimes(1);
    expect(stored[0]?.content).toContain(MEDIA_STOPPED_TEXT);
  });

  it('a Stop ends the continuation of a cut lane answer', async () => {
    const h = harness((call, _index, stops) => {
      if (call.kind === 'continue') stops.stop('t1');
      return { content: 'x', finishReason: 'length' };
    });

    const stored = await runCompare(h, [BIG], 'a short file');

    expect(h.calls.map((call) => call.kind)).toEqual(['answer', 'continue']);
    expect(stored[0]?.content).toBe('xx');
  });
});

describe('Compare lanes on a limited balance', () => {
  /** Notes longer than the cut of the file the up-front hold was sized for. */
  const LONG_NOTE = 'noted detail '.repeat(25);
  const noted: Script = (call) => (call.kind === 'read' ? { content: LONG_NOTE } : null);

  /** The up-front hold of the small lane, taken from a run with no balance limit. */
  async function laneHoldPrice(): Promise<number> {
    const h = harness(noted);
    await runCompare(h, [SMALL]);
    const reserved = h.execution.reserveCompareLane.mock.calls[0]?.[0] as {
      context: AssembledContext;
    };
    return priceOf(reserved.context);
  }

  it('reads every part, because the lane hold is released first, and holds the answer for what it is really sent', async () => {
    // Enough for the up-front hold and what the reading really costs, never for a parked hold plus one part.
    const balance = (await laneHoldPrice()) + 40_000;
    const wallet = new FakeWallet(balance);
    const h = harness(noted, false, wallet);

    const stored = await runCompare(h, [SMALL]);

    expect(h.reads().length).toBeGreaterThan(1);
    const answer = h.calls.find((call) => call.via === 'stream');
    const sent = fileTextOf(answer?.context ?? sharedContext(''));
    expect(sent).toContain('The whole of "big.txt"');
    expect(sent).not.toContain('could not be read');
    expect(answer?.payg?.hold).toBeUndefined();
    const cutLength = fileTextOf(
      (h.execution.reserveCompareLane.mock.calls[0]?.[0] as { context: AssembledContext }).context,
    ).length;
    expect(sent.length).toBeGreaterThan(cutLength);
    // Held for the final context, so nothing of it is cut off by the cap at settlement.
    expect(wallet.answers).toHaveLength(1);
    expect(wallet.answers[0]?.held).toBe(wallet.answers[0]?.needed);
    expect(stored[0]?.content).toBe(`answer from ${SMALL}`);
  });

  it('fails the lane with the normal credit refusal when its answer cannot be reserved after reading', async () => {
    const h = harness((call) => {
      if (call.via === 'stream' && call.model === SMALL) {
        throw creditRefusal();
      }
      return null;
    });

    const stored = await runCompare(h, [SMALL, BIG]);

    expect(h.reads(SMALL).length).toBeGreaterThan(1);
    const refused = h.calls.find((call) => call.via === 'stream' && call.model === SMALL);
    expect(refused?.payg?.hold).toBeUndefined();
    expect(stored[0]?.content).toContain(CREDIT_REFUSAL);
    expect(stored[0]?.content).not.toContain('answer from');
    expect(stored[1]?.content).toBe(`answer from ${BIG}`);
  });
});

describe('Consensus candidates', () => {
  function consensus(h: ReturnType<typeof harness>) {
    return new ConsensusExecutionManager(
      h.executionManager,
      { build: vi.fn() } as never,
      { create: vi.fn() } as never,
      h.stream as never,
      { enrichForOrchestration: vi.fn() } as never,
      { recordUsage: vi.fn() } as never,
      undefined,
      undefined,
      h.longIo,
    );
  }

  const models = [SMALL, BIG].map((model) => ({ provider: 'OLLAMA_CLOUD', model }));

  it('reads parts for the small candidate only, on the consensus ledger, and continues a cut candidate', async () => {
    const h = harness((call) => {
      if (call.kind === 'answer' && call.model === BIG) {
        return { content: 'cut ', finishReason: 'max_tokens' };
      }
      return call.kind === 'continue' ? { content: 'and whole.' } : null;
    });

    const responses = await consensus(h)['executeAllModels'](
      't1',
      models,
      sharedContext(),
      undefined,
      'group-9',
    );

    expect(h.reads(SMALL).length).toBeGreaterThan(1);
    expect(h.reads(BIG)).toHaveLength(0);
    expect(h.reads().every((read) => read.ledger === TokenLedgerContext.CONSENSUS)).toBe(true);
    expect(h.reads()[0]?.payg?.requestId).toMatch(/^group-9:C1:read:f1:0$/u);
    expect(responses.map((r) => r.content)).toEqual([`answer from ${SMALL}`, 'cut and whole.']);
    expect(responses.map((r) => r.writtenInFull)).toEqual([undefined, true]);
    const continuation = h.calls.find((call) => call.kind === 'continue');
    expect(continuation?.payg?.surface).toBe(PaygSurface.ORCHESTRATION);
    expect(continuation?.payg?.requestId).toBeUndefined();
  });

  it('keeps an answer written in full as the final answer instead of the short merge', () => {
    const manager = consensus(harness());
    const merged = {
      finalAnswer: 'a 40-word merge of the openings',
      analysis: {} as never,
      modelBreakdown: [],
    };
    const lane = (content: string, writtenInFull?: boolean) => ({
      provider: 'P',
      model: 'm',
      content,
      latencyMs: 1,
      inputTokens: null,
      outputTokens: null,
      status: 'completed' as const,
      errorMessage: null,
      ...(writtenInFull === true ? { writtenInFull } : {}),
    });

    expect(
      manager['keepAnswerWrittenInFull'](
        merged,
        [lane('short'), lane('x'.repeat(900), true)],
        false,
      ).finalAnswer,
    ).toBe('x'.repeat(900));
    expect(manager['keepAnswerWrittenInFull'](merged, [lane('short')], false)).toBe(merged);
  });

  it('takes the old path when the file fits, and a Stop ends reading', async () => {
    const fits = harness();
    await consensus(fits)['executeAllModels'](
      't1',
      [models[1] as (typeof models)[number]],
      sharedContext(),
      undefined,
      'g',
    );
    expect(fits.calls).toHaveLength(1);
    expect(fileTextOf(fits.calls[0]?.context ?? sharedContext(''))).toBe(WHOLE);

    const h = harness((call, _index, stops) => {
      if (call.kind === 'read') stops.stop('t1');
      return null;
    });
    // The orchestrated turn holds the thread's Stop key, as runInMediaTurn does.
    const responses = await h.longIo.underStop('t1', async () =>
      consensus(h)['executeAllModels'](
        't1',
        [models[0] as (typeof models)[number]],
        sharedContext(),
        undefined,
        'g',
      ),
    );
    expect(h.reads().length).toBeLessThanOrEqual(3);
    expect(h.calls.some((call) => call.kind === 'answer')).toBe(false);
    expect(responses[0]).toMatchObject({ status: 'failed', errorMessage: MEDIA_STOPPED_TEXT });
  });
});

describe('Escalation tiers', () => {
  function escalation(h: ReturnType<typeof harness>, score = 1) {
    return new EscalationChainManager(
      h.executionManager,
      { build: vi.fn() } as never,
      { create: vi.fn() } as never,
      h.stream as never,
      { checkResponseQuality: vi.fn(() => ({ score })) } as never,
      { enrichForOrchestration: vi.fn() } as never,
      undefined,
      h.longIo,
    );
  }

  const chain = [SMALL, BIG].map((model) => ({ provider: 'OLLAMA_CLOUD', model }));

  it('reads parts on the escalation ledger and continues a cut tier before judging it', async () => {
    const h = harness((call) => {
      if (call.kind === 'answer') {
        return { content: 'part one, ', finishReason: 'length' };
      }
      return call.kind === 'continue' ? { content: 'part two.' } : null;
    });

    const result = await escalation(h)['runChain'](
      't1',
      REQUEST,
      chain,
      sharedContext(),
      undefined,
    );

    expect(h.reads().length).toBeGreaterThan(1);
    expect(h.reads().every((read) => read.ledger === TokenLedgerContext.ESCALATION_CHAIN)).toBe(
      true,
    );
    expect(result.finalAnswer).toBe('part one, part two.');
    expect(result.stepUsed).toBe(1);
  });

  it('a Stop while a tier reads ends the chain: no later tier reads or answers', async () => {
    const h = harness((call, _index, stops) => {
      if (call.kind === 'read') stops.stop('t1');
      return null;
    });
    const manager = escalation(h, 0);

    const result = await h.longIo.underStop('t1', async () =>
      manager['runChain']('t1', REQUEST, chain, sharedContext(), undefined),
    );

    expect(result.stepResults).toHaveLength(1);
    expect(result.stepResults[0]?.errorMessage).toBe(MEDIA_STOPPED_TEXT);
    expect(h.calls.some((call) => call.model === BIG)).toBe(false);
    expect(h.calls.some((call) => call.kind === 'answer')).toBe(false);
  });

  it('takes the old path when the tier can hold the file', async () => {
    const h = harness();

    await escalation(h)['runChain']('t1', REQUEST, [chain[1] as never], sharedContext(), undefined);

    expect(h.calls).toHaveLength(1);
    expect(fileTextOf(h.calls[0]?.context ?? sharedContext(''))).toBe(WHOLE);
  });
});

describe('the labs, through the shared mode gateway', () => {
  const bundle = (text = WHOLE) =>
    ({ context: sharedContext(text), threadSettings: undefined }) as never;
  const request = (model: string, longIo: LongIoPolicy, requestId: string) => ({
    bundle: bundle(),
    prompt: 'Check the figures in the file',
    provider: 'OLLAMA_CLOUD',
    model,
    ledgerContext: TokenLedgerContext.BEST_OF_N,
    paygCall: { workflow: 'best-of-n', requestId },
    longIo,
  });
  const LONG_ID = `task-decomposition:sub-task:${'a'.repeat(36)}`;

  it('reads in parts once per model, meters every part with a short request id, and continues a cut answer', async () => {
    const h = harness((call, index) => {
      if (call.kind === 'answer' && index < 40) {
        return { content: 'lab ', finishReason: 'length' };
      }
      return call.kind === 'continue' ? { content: 'done.' } : null;
    });
    const gateway = new ModeExecutionGatewayManager(h.executionManager, h.longIo);

    const [first, second] = await Promise.all([
      gateway.run(request(SMALL, LongIoPolicy.NOTES, LONG_ID)),
      gateway.run(request(SMALL, LongIoPolicy.NOTES, `${LONG_ID}-2`)),
    ]);

    const parts = new Set(h.reads().map((read) => read.payg?.requestId));
    expect(h.reads().length).toBeGreaterThan(1);
    expect(parts.size).toBe(h.reads().length);
    // The meter refuses an id over 128 characters; the provider retry suffix must still fit.
    expect(h.reads().every((read) => (read.payg?.requestId?.length ?? 999) <= 100)).toBe(true);
    expect(h.reads().every((read) => read.ledger === TokenLedgerContext.BEST_OF_N)).toBe(true);
    const answers = h.calls.filter((call) => call.kind === 'answer');
    expect(answers).toHaveLength(2);
    expect(answers.every((call) => fileTextOf(call.context).includes('The whole of'))).toBe(true);
    expect(first.content).toBe('lab done.');
    expect(second.content).toBe('lab done.');
    const continuation = h.calls.find((call) => call.kind === 'continue');
    expect(continuation?.payg).toEqual({ workflow: 'best-of-n', threadId: 't1' });
    // A notes-only call never asks the each-part judge.
    expect(h.gate.askPlanner).not.toHaveBeenCalled();
  });

  it('leaves an unclassified or grading call exactly as before: no window lookup, no reading, no continuation', async () => {
    const h = harness(() => ({ content: '{"score":1', finishReason: 'length' }));
    const gateway = new ModeExecutionGatewayManager(h.executionManager, h.longIo);

    const graded = await gateway.run(request(SMALL, LongIoPolicy.NONE, 'check-1'));

    expect(graded.content).toBe('{"score":1');
    expect(h.calls).toHaveLength(1);
    expect(fileTextOf(h.calls[0]?.context ?? sharedContext(''))).toBe(WHOLE);
    expect(h.windows.findContextWindowTokens).not.toHaveBeenCalled();
    expect(h.narration.append).not.toHaveBeenCalled();
  });

  it('a Stop of the orchestrated turn ends the reading and no answer call is made', async () => {
    const h = harness((call, _index, stops) => {
      if (call.kind === 'read') stops.stop('t1');
      return null;
    });
    const gateway = new ModeExecutionGatewayManager(h.executionManager, h.longIo);

    const result = await h.longIo.underStop('t1', async () =>
      gateway.run(request(SMALL, LongIoPolicy.FULL, 'lab-stop')),
    );

    expect(result.content).toBe(MEDIA_STOPPED_TEXT);
    expect(h.calls.some((call) => call.kind === 'answer')).toBe(false);
  });

  it('a Stop recorded by the orchestrated turn still holds for a later stage of that turn', async () => {
    const h = harness();
    const gateway = new ModeExecutionGatewayManager(h.executionManager, h.longIo);

    const later = await h.turns.runScoped('t1', async () => {
      // The Stop lands between two stages: the Stop service forgets the controller once it aborts it.
      h.stops.stop('t1');
      return gateway.run(request(SMALL, LongIoPolicy.NOTES, 'pipeline:stage:2'));
    });

    expect(later.content).toBe(MEDIA_STOPPED_TEXT);
    expect(h.calls).toHaveLength(0);
  });
});
