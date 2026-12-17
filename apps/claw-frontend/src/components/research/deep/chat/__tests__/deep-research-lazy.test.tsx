import { describe, expect, it, vi } from 'vitest';

const loaders = vi.hoisted(() => [] as Array<() => Promise<unknown>>);
vi.mock('next/dynamic', () => ({
  default: (loader: () => Promise<unknown>) => {
    loaders.push(loader);
    return () => null;
  },
}));

describe('the lazy Deep research pieces', () => {
  it('load the real component only when asked for it', async () => {
    await import('@/components/research/deep/chat/deep-research-bubble.lazy');
    await import('@/components/research/deep/chat/deep-research-gate-dialog.lazy');
    await import('@/components/research/deep/chat/deep-research-suggestion-card.lazy');
    expect(loaders).toHaveLength(3);
    const loaded = await Promise.all(loaders.map((load) => load()));
    expect(loaded.every((component) => typeof component === 'function')).toBe(true);
  });
});
