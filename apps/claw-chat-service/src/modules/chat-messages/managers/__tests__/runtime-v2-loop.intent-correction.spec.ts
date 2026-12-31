import { type Mock, vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { BusinessException } from '../../../../common/errors';
import {
  RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_CODE,
  RUNTIME_V2_TRANSIENT_PROVIDER_CODE,
} from '../../constants/runtime-v2-failure.constants';
import { RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS } from '../../utilities/runtime-v2-model-output.utility';
import { RuntimeV2LoopManager } from '../runtime-v2-loop.manager';

/**
 * A model that announces work and stops is asked to act — and the asking is
 * never allowed to fail quietly.
 *
 * `nudgeIntoActing` caught a failed correction with a bare `catch { return
 * latest }`. That abandoned the remaining attempts and stored the announcement
 * as the run's completed answer, logging nothing at all. A supervised run ended
 * on "Let me also check the existing test file content.", the extension
 * reported success, and the backend recorded `terminal: completed` with 180
 * characters. The guard against the silent stop had become the silent stop.
 *
 * Compounding it, the correction turn called the provider and parsed the reply
 * outside the repair path every other turn uses — and a correction instruction
 * is exactly what provokes a malformed tool request, so the throw it caused was
 * the throw being swallowed.
 */
describe('RuntimeV2LoopManager unfulfilled-intent correction', () => {
  const definition = {
    schemaVersion: '2.0',
    name: 'workspace.files',
    version: '2.0.0',
    description: 'Bounded workspace discovery.',
    operations: ['list'],
    riskClasses: ['inspect'],
    targetIds: ['target:workspace'],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  };
  const binding = {
    ownerId: 'owner_1',
    threadId: 'thread_1',
    messageId: 'message_1',
    runId: 'run_1',
    provider: 'OLLAMA',
    model: 'minimax-m2.7',
    epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
    toolDefinitions: [definition],
  };

  // The exact sentence that ended a supervised run.
  const ANNOUNCEMENT =
    'Now I have the full file content from the initial tool result. Let me also check the existing test file content.';

  function toolJson(): string {
    return JSON.stringify({
      kind: 'tool',
      toolName: 'workspace.files',
      toolVersion: '2.0.0',
      operation: 'list',
      arguments: { rootKey: 'workspace-1', path: '' },
      targetId: 'target:workspace',
    });
  }

  function nudge(
    callProvider: Mock,
    content = ANNOUNCEMENT,
    firstTurn = false,
  ): Promise<{ output: { kind: string } }> {
    const loop = new RuntimeV2LoopManager(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { callProvider } as never,
      {} as never,
    );
    return (
      loop as unknown as {
        turnWithDriftCorrection: (
          bound: unknown,
          context: unknown,
          routingMode: string,
          turn: unknown,
          firstTurn: boolean,
        ) => Promise<{ output: { kind: string } }>;
      }
    ).turnWithDriftCorrection(
      binding,
      { systemPrompt: 'base' },
      'MANUAL_MODEL',
      { response: { content }, output: { kind: 'final', content } },
      firstTurn,
    );
  }

  it('turns an announcement into the tool call it announced', async () => {
    const callProvider = vi.fn().mockResolvedValueOnce({ content: toolJson() });

    await expect(nudge(callProvider)).resolves.toMatchObject({ output: { kind: 'tool' } });
    expect(callProvider).toHaveBeenCalledTimes(1);
  });

  // "I need the actual file hash before I can patch. Let me read the file
  // first." — a model withholding a request over a precondition it believes is
  // mandatory. contentHash is optional, and reading the file is itself the tool
  // call it was describing, but the correction never said either, so the run
  // ended having done nothing three narrations later.
  it('tells a model blocked on a precondition to request it rather than describe it', async () => {
    const callProvider = vi.fn().mockResolvedValueOnce({ content: toolJson() });

    await nudge(callProvider);

    const correction = (callProvider.mock.calls[0]?.[2] as { systemPrompt: string }).systemPrompt;
    expect(correction).toContain('fetching that IS the tool call to make now');
    expect(correction).toContain('contentHash');
  });

  it('repairs a malformed correction instead of discarding the whole run', async () => {
    // The correction asks for a tool request, which is when a model is most
    // likely to produce a slightly wrong one. Inline parsing threw here, and
    // the caller swallowed it.
    const callProvider = vi
      .fn()
      .mockResolvedValueOnce({
        content: JSON.stringify({ kind: 'tool', toolName: 'workspace.shell' }),
      })
      .mockResolvedValueOnce({ content: toolJson() });

    await expect(nudge(callProvider)).resolves.toMatchObject({ output: { kind: 'tool' } });
  });

  it('keeps asking after a correction attempt fails outright', async () => {
    // One transient failure used to end every remaining attempt. The provider
    // fails once, then answers correctly, and the run must survive that.
    const callProvider = vi
      .fn()
      .mockRejectedValueOnce(new Error('connector unreachable'))
      .mockRejectedValueOnce(new Error('connector unreachable'))
      .mockResolvedValueOnce({ content: toolJson() });

    await expect(nudge(callProvider)).resolves.toMatchObject({ output: { kind: 'tool' } });
    expect(callProvider.mock.calls.length).toBeGreaterThan(1);
  });

  it('fails loudly, naming the last correction failure, rather than reporting success', async () => {
    const callProvider = vi.fn().mockRejectedValue(new Error('connector unreachable'));

    await expect(nudge(callProvider)).rejects.toMatchObject({
      code: RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_CODE,
    });
    await expect(nudge(callProvider)).rejects.toThrow(/connector unreachable/u);
  });

  it('spends every attempt it is given before giving up', async () => {
    const callProvider = vi.fn().mockRejectedValue(new Error('connector unreachable'));

    await expect(nudge(callProvider)).rejects.toBeDefined();
    // Each attempt calls the provider once; a repair only happens when a reply
    // arrives, and none does here.
    expect(callProvider).toHaveBeenCalledTimes(RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS);
  });

  // Live, 2026-12-24: the file was written, the closing report was corrected three times, then failed.
  it.each([
    'I created `src/orders/orders.controller.ts`. I have not compiled it. If you use Express, I will switch it to a router.',
    "I created `src/orders/orders.controller.ts`. I can't run it without a database.",
  ])('takes a report of finished work as the answer, with no extra call: %s', async (report) => {
    const callProvider = vi.fn();

    await expect(nudge(callProvider, report)).resolves.toMatchObject({ output: { kind: 'final' } });
    expect(callProvider).not.toHaveBeenCalled();
  });

  it('never says nothing ran once tools have run', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: ANNOUNCEMENT });

    await expect(nudge(callProvider)).rejects.toThrow(/already did is kept/u);
    await expect(nudge(callProvider, ANNOUNCEMENT, true)).rejects.toThrow(/nothing ran/u);
  });

  it('returns a corrected reply that asks to confirm a deletion, without pushing again', async () => {
    const question = 'I will delete the old migrations folder next. Should I delete it?';
    const callProvider = vi.fn().mockResolvedValue({ content: question });

    await expect(nudge(callProvider)).resolves.toMatchObject({
      output: { kind: 'final', content: question },
    });
    expect(callProvider).toHaveBeenCalledTimes(1);
    const correction = (callProvider.mock.calls[0]?.[2] as { systemPrompt: string }).systemPrompt;
    expect(correction).toContain('This confirms nothing destructive or out of scope');
  });

  it('never accepts a second announcement as the answer', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: ANNOUNCEMENT });

    await expect(nudge(callProvider)).rejects.toMatchObject({
      code: RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_CODE,
    });
  });
});

/**
 * A provider that answers 500 has said nothing about the request. Ending the
 * run on it threw away every tool already executed — observed mid-task, with
 * sixteen tools admitted and an edit pending.
 */
describe('RuntimeV2LoopManager transient provider retry', () => {
  const binding = {
    ownerId: 'owner_1',
    threadId: 'thread_1',
    messageId: 'message_1',
    runId: 'run_1',
    provider: 'OLLAMA',
    model: 'glm-5.2',
    epochs: { account: 1, workspace: 1, target: 1, policy: 1 },
    toolDefinitions: [],
  };

  // The old RUNTIME_V2_TRANSIENT_PROVIDER_RETRIES constant: the registry default of chat.runtimeV2TransientProviderRetries.
  const OLD_TRANSIENT_RETRIES = 3;
  const RETRIES_KEY = chatSettingsRegistry.settings.runtimeV2TransientProviderRetries.key;

  function call(callProvider: Mock, settings?: CachedSettingsReader): Promise<{ content: string }> {
    const loop = new RuntimeV2LoopManager(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { callProvider } as never,
      {} as never,
      undefined,
      undefined,
      settings,
    );
    return (
      loop as unknown as {
        callRuntimeProvider: (
          bound: unknown,
          context: unknown,
          routingMode: string,
        ) => Promise<{ content: string }>;
      }
    ).callRuntimeProvider(binding, { systemPrompt: 'base' }, 'MANUAL_MODEL');
  }

  it('retries an unavailable provider and keeps the run', async () => {
    const callProvider = vi
      .fn()
      .mockRejectedValueOnce(
        new BusinessException('Internal Server Error', RUNTIME_V2_TRANSIENT_PROVIDER_CODE),
      )
      .mockResolvedValueOnce({ content: '{"kind":"final","content":"done"}' });

    await expect(call(callProvider)).resolves.toMatchObject({ content: expect.any(String) });
    expect(callProvider).toHaveBeenCalledTimes(2);
  });

  it('gives up after the configured retries rather than looping forever', async () => {
    const callProvider = vi
      .fn()
      .mockRejectedValue(
        new BusinessException('Internal Server Error', RUNTIME_V2_TRANSIENT_PROVIDER_CODE),
      );
    // The three waits are 7.5 seconds of backoff: a fake clock runs them without sleeping.
    vi.useFakeTimers();
    try {
      const started = Date.now();
      const refused = expect(call(callProvider)).rejects.toMatchObject({
        code: RUNTIME_V2_TRANSIENT_PROVIDER_CODE,
      });
      await vi.runAllTimersAsync();
      await refused;
      expect(Date.now() - started).toBe(500 + 2_000 + 5_000);
    } finally {
      vi.useRealTimers();
    }
    expect(callProvider).toHaveBeenCalledTimes(OLD_TRANSIENT_RETRIES + 1);
  });

  it('the registry default of chat.runtimeV2TransientProviderRetries is the old 3', () => {
    expect(chatSettingsRegistry.settings.runtimeV2TransientProviderRetries.default).toBe(
      OLD_TRANSIENT_RETRIES,
    );
  });

  it('retries as many times as the stored chat.runtimeV2TransientProviderRetries says', async () => {
    const settings = await createLoadedSettingsReader(async () => [storedRow(RETRIES_KEY, '1')]);
    const callProvider = vi
      .fn()
      .mockRejectedValue(
        new BusinessException('Internal Server Error', RUNTIME_V2_TRANSIENT_PROVIDER_CODE),
      );

    await expect(call(callProvider, settings)).rejects.toMatchObject({
      code: RUNTIME_V2_TRANSIENT_PROVIDER_CODE,
    });
    expect(callProvider).toHaveBeenCalledTimes(2);
  });

  it('ends the run on the first transient failure when the stored retries are 0', async () => {
    const settings = await createLoadedSettingsReader(async () => [storedRow(RETRIES_KEY, '0')]);
    const callProvider = vi
      .fn()
      .mockRejectedValue(
        new BusinessException('Internal Server Error', RUNTIME_V2_TRANSIENT_PROVIDER_CODE),
      );

    await expect(call(callProvider, settings)).rejects.toMatchObject({
      code: RUNTIME_V2_TRANSIENT_PROVIDER_CODE,
    });
    expect(callProvider).toHaveBeenCalledTimes(1);
  });

  it('keeps the old 3 retries when the registry cannot be read, and does not throw', async () => {
    const settings = createSettingsReader(async () => {
      throw new Error('database unavailable');
    });
    await settings.refresh();
    const callProvider = vi
      .fn()
      .mockRejectedValueOnce(
        new BusinessException('Internal Server Error', RUNTIME_V2_TRANSIENT_PROVIDER_CODE),
      )
      .mockResolvedValueOnce({ content: '{"kind":"final","content":"done"}' });

    await expect(call(callProvider, settings)).resolves.toMatchObject({
      content: expect.any(String),
    });
    expect(callProvider).toHaveBeenCalledTimes(2);
  });

  it('never retries a request the provider rejected', async () => {
    // A 4xx is the same failure every time; retrying only makes the error slower.
    const callProvider = vi
      .fn()
      .mockRejectedValue(new BusinessException('Bad request', 'CLOUD_PROVIDER_REQUEST_FAILED'));

    await expect(call(callProvider)).rejects.toBeDefined();
    expect(callProvider).toHaveBeenCalledTimes(1);
  });
});
