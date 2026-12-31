import { beforeEach, describe, expect, it, vi } from 'vitest';

import { chatSettingsRegistry } from '../../../tunable-settings/settings/chat.settings';
import type { RuntimeV2BoundInput } from '../../types/runtime-v2-store.types';
import { RuntimeV2PreviewManager } from '../runtime-v2-preview.manager';

const binding = { runId: 'run-0001', claimId: 'claim-1' } as RuntimeV2BoundInput;
const prose = 'A sentence that is long enough to pass the holdback window of the gate. ';

function setup(values: Record<string, unknown> = {}) {
  const store = { appendPreview: vi.fn().mockResolvedValue(true) };
  const all: Record<string, unknown> = {
    'chat.agentPreviewEnabled': true,
    'chat.agentPreviewFlushMs': 250,
    'chat.agentPreviewMaxEventsPerRun': 150,
    ...values,
  };
  const settings = { get: (definition: { key: string }) => all[definition.key] };
  return { store, manager: new RuntimeV2PreviewManager(store as never, settings as never) };
}

describe('RuntimeV2PreviewManager', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
  });

  it('is off by default', () => {
    expect(chatSettingsRegistry.settings.agentPreviewEnabled.default).toBe(false);
    const manager = new RuntimeV2PreviewManager({} as never, undefined);

    expect(manager.open(binding)).toBeUndefined();
  });

  it('stays off without a claim', () => {
    expect(setup().manager.open({ runId: 'r' } as RuntimeV2BoundInput)).toBeUndefined();
  });

  it('coalesces text by the flush interval', async () => {
    const { store, manager } = setup();
    const preview = manager.open(binding);
    preview?.sink.text(prose);
    preview?.sink.text(prose);
    vi.advanceTimersByTime(250);
    preview?.sink.text(prose);
    await preview?.close();

    expect(store.appendPreview).toHaveBeenCalledTimes(2);
    expect(store.appendPreview.mock.calls[0]?.[0]).toMatchObject({
      claimId: 'claim-1',
      hidden: false,
      maxEvents: 150,
    });
  });

  it('withdraws what it showed once a tool call starts, and shows nothing after it', async () => {
    const { store, manager } = setup();
    const preview = manager.open(binding);
    preview?.sink.text(prose);
    preview?.sink.toolCall();
    vi.advanceTimersByTime(1_000);
    preview?.sink.text(prose);
    preview?.sink.toolCall();
    await preview?.close();

    expect(store.appendPreview.mock.calls.map(([input]) => input.hidden)).toEqual([false, true]);
    expect(store.appendPreview.mock.calls[1]?.[0].text).toBe('');
  });

  it('writes nothing for a call that goes straight to a tool', async () => {
    const { store, manager } = setup();
    const preview = manager.open(binding);
    preview?.sink.toolCall();
    await preview?.close();

    expect(store.appendPreview).not.toHaveBeenCalled();
  });

  it('reports as shown only the text the journal accepted, a withdrawn preview included', async () => {
    const { store, manager } = setup();
    store.appendPreview.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const preview = manager.open(binding);
    preview?.sink.text(prose);
    vi.advanceTimersByTime(250);
    preview?.sink.text(prose);
    const first = store.appendPreview.mock.calls.length;
    preview?.sink.toolCall();

    const shown = await preview?.sink.shown();

    expect(first).toBe(0);
    expect(shown).toBe(store.appendPreview.mock.calls[0]?.[0].text);
    expect(shown?.length).toBeGreaterThan(0);
  });

  it('never fails the paid turn when the journal refuses a preview', async () => {
    const { store, manager } = setup();
    store.appendPreview.mockRejectedValue(new Error('RUN_TERMINAL'));
    const preview = manager.open(binding);
    preview?.sink.text(prose);

    await expect(preview?.close()).resolves.toBeUndefined();
  });
});
