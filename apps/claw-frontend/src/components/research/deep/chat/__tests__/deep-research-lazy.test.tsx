import { describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({
  loaders: [] as Array<() => Promise<unknown>>,
  loaded: [] as string[],
}));
vi.mock('next/dynamic', () => ({
  default: (loader: () => Promise<unknown>) => {
    world.loaders.push(loader);
    return () => null;
  },
}));
// The pieces themselves are stand-ins: this file proves when they are fetched, and loading their real
// import trees took longer than the test limit on a busy machine. The compiler checks the export names.
vi.mock('@/components/research/deep/chat/deep-research-bubble', () => {
  world.loaded.push('bubble');
  return { DeepResearchBubble: 'bubble' };
});
vi.mock('@/components/research/deep/chat/deep-research-gate-dialog', () => {
  world.loaded.push('gate');
  return { DeepResearchGateDialog: 'gate' };
});
vi.mock('@/components/research/deep/chat/deep-research-suggestion-card', () => {
  world.loaded.push('suggestion');
  return { DeepResearchSuggestionCard: 'suggestion' };
});

describe('the lazy Deep research pieces', () => {
  it('load the real component only when asked for it', async () => {
    await import('@/components/research/deep/chat/deep-research-bubble.lazy');
    await import('@/components/research/deep/chat/deep-research-gate-dialog.lazy');
    await import('@/components/research/deep/chat/deep-research-suggestion-card.lazy');
    expect(world.loaders).toHaveLength(3);
    expect(world.loaded).toEqual([]);

    await expect(world.loaders[0]?.()).resolves.toBe('bubble');
    expect(world.loaded).toEqual(['bubble']);
    await expect(Promise.all(world.loaders.slice(1).map((load) => load()))).resolves.toEqual([
      'gate',
      'suggestion',
    ]);
  });
});
