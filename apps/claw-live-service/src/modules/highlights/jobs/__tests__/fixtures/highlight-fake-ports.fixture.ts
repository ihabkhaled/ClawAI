import type { Mock } from 'vitest';

import type {
  FakeModelsSpies,
  FakeProbeSpies,
  FakePublicationSpies,
  FakeRegistrySpies,
  FakeStoreSpies,
  FakeWorkspaceSpies,
} from './highlight-fake-ports.types';

/** The other packages' ports, as spies. Only what the control routes call does anything. */
export class FakeHighlightPorts {
  readonly probe: FakeProbeSpies = {
    probe: vi.fn(),
    readProbeToken: vi.fn((token: string, userId: string): unknown =>
      token === `probe-of-${userId}`
        ? {
            userId,
            sourceUrl: 'https://videos.example/watch?v=1&secret=share-token',
            platform: 'VIMEO',
            watchUrl: 'https://videos.example/1',
            sourceIdentity: 'vimeo:1',
            durationMs: 600_000,
            title: 'A talk',
            expiresAt: new Date(Date.now() + 60_000),
          }
        : null,
    ),
  };

  readonly models: FakeModelsSpies = {
    invokePlatform: vi.fn(),
    invokePicked: vi.fn(),
    admitPicks: vi.fn(
      async (_userId: string, picks: { provider: string; model: string }[]): Promise<unknown[]> =>
        picks.map((pick) => ({ ...pick, supportsVision: true, refusal: null })),
    ),
  };

  readonly estimates: { estimate: Mock<() => Promise<unknown>> } = {
    estimate: vi.fn(async (): Promise<unknown> => ({
      lowMicroUsd: 500_000n,
      highMicroUsd: 1_000_000n,
      sourceMinutes: 10,
      renditionCount: 3,
      dailyTokens: 120_000,
    })),
  };

  readonly publications: FakePublicationSpies = {
    availability: vi.fn(async (): Promise<string> => 'AVAILABLE'),
    enqueueForJob: vi.fn(async (): Promise<number> => 0),
    cancelForJob: this.resolving(),
    cancelForClip: this.resolving(),
    purgeUser: this.resolving(),
  };

  readonly tiktok = {
    cancelForJob: this.resolving(),
    cancelForClip: this.resolving(),
    purgeUser: this.resolving(),
  };

  readonly store: FakeStoreSpies = { put: vi.fn(), openRange: vi.fn(), delete: this.resolving() };

  readonly workspace: FakeWorkspaceSpies = {
    removeJobFiles: this.resolving(),
    diskUsage: vi.fn(async (): Promise<{ usedBytes: bigint; freeBytes: bigint }> => ({
      usedBytes: 10n,
      freeBytes: 20n,
    })),
  };

  readonly events: { publish: Mock<() => Promise<void>>; discard: Mock<() => Promise<void>> } = {
    publish: this.resolving(),
    discard: this.resolving(),
  };

  readonly registry: FakeRegistrySpies = {
    register: vi.fn(),
    missingStages: vi.fn((): string[] => []),
  };

  private resolving(): Mock<() => Promise<void>> {
    return vi.fn((): Promise<void> => Promise.resolve());
  }
}
