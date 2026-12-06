import { vi } from 'vitest';
// AUTO is meant to be smart: the gate reads the chat, so a turn whose answer is already in it is not researched
// again (owner report 2026-12-06). The gate itself is faked here; its use of the chat is proven in harness-council.spec.
import { ContextAssemblyManager } from '../context-assembly.manager';
import { ResearchMode } from '../../../../common/enums';

type ResolveMode = (
  userId: string,
  mode: ResearchMode | undefined,
  intent: string,
  hasCrawlTarget: boolean,
  conversation: string,
) => Promise<ResearchMode>;

const build = (needsWeb: ReturnType<typeof vi.fn>) =>
  new ContextAssemblyManager(
    { select: vi.fn() } as never,
    { retrieve: vi.fn() } as never,
    { needsWeb } as never,
    { hasResearchAccess: vi.fn().mockResolvedValue(true) } as never,
  ) as unknown as { resolveResearchMode: ResolveMode };

describe('AUTO research gate reads the chat', () => {
  it('passes the conversation to the gate and skips research when it says the chat has the answer', async () => {
    const needsWeb = vi.fn().mockResolvedValue({ needsWeb: false, reason: 'in the chat' });
    const manager = build(needsWeb);

    const mode = await manager.resolveResearchMode(
      'u1',
      ResearchMode.AUTO,
      'explain it in bullets',
      false,
      'ASSISTANT: Infinite Runs is a mode where...',
    );

    expect(needsWeb).toHaveBeenCalledWith(
      'explain it in bullets',
      'ASSISTANT: Infinite Runs is a mode where...',
    );
    expect(mode).toBe(ResearchMode.NONE);
  });

  it('still searches when the gate says the chat does not have it', async () => {
    const manager = build(vi.fn().mockResolvedValue({ needsWeb: true, reason: 'new topic' }));
    await expect(
      manager.resolveResearchMode('u1', ResearchMode.AUTO, 'latest scores', false, ''),
    ).resolves.toBe(ResearchMode.SEARCH);
  });

  it('never asks the gate when the user picked a mode themselves', async () => {
    const needsWeb = vi.fn();
    const manager = build(needsWeb);
    await expect(
      manager.resolveResearchMode('u1', ResearchMode.SEARCH, 'x', false, 'ASSISTANT: y'),
    ).resolves.toBe(ResearchMode.SEARCH);
    expect(needsWeb).not.toHaveBeenCalled();
  });
});
