import { describe, expect, it, vi } from 'vitest';

import { buildHarness, reading } from '../../file-turn/__tests__/support/file-turn.harness';
import { SurfaceFileTurnManager } from '../managers/surface-file-turn.manager';

/**
 * Compare, Consensus, Escalation and every lab ask SurfaceFileTurnManager whether a send is a file request
 * (rules/59). A send that names an attached app is not: the surface runs its models, which hold its tools.
 */
function surface(intent: ReturnType<typeof reading>) {
  const create = vi.fn(async (row: { id?: string }) => ({ ...row, id: row.id ?? 'message-1' }));
  const manager = new SurfaceFileTurnManager(
    buildHarness([]).manager,
    {} as never,
    {} as never,
    { findRecentByThreadId: async () => [], create } as never,
    { emitCompletion: vi.fn() } as never,
    { publishConfirmed: vi.fn(async () => {}) } as never,
  );
  vi.spyOn(manager, 'readIntent').mockResolvedValue({
    kind: 'FILE',
    confidence: 0.9,
    source: 'MODEL',
    file: intent,
  });
  const send = (content: string, label: string) =>
    manager.answer({
      userId: 'user-1',
      threadId: 'thread-1',
      openThread: async () => 'thread-1',
      content,
      pluginRefs: [{ installId: '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a10', label }],
    });
  return { send, create };
}

describe('a named attached app on Compare and the labs', () => {
  it.each([
    'Draw a flowchart of a login with draw.io',
    'ارسم مخطط باستخدام draw.io لعملية تسجيل الدخول',
    'Run create_diagram with draw.io for a login',
  ])('leaves "%s" to the models and their tools', async (content) => {
    const { send, create } = surface(reading({ outputFormats: ['png'] }));

    await expect(send(content, 'draw.io (diagrams.net)')).resolves.toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('still makes the document a send asks for', async () => {
    const { send } = surface(reading({ outputFormats: ['pdf'] }));

    await expect(
      send('make me a PDF of the plan', 'draw.io (diagrams.net)'),
    ).resolves.toMatchObject({ fileAnswer: true });
  });
});
