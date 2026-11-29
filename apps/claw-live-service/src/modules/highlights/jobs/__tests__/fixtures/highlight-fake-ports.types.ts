import type { Mock } from 'vitest';

type Resolving = Mock<() => Promise<void>>;

export type FakeProbeSpies = {
  probe: Mock;
  readProbeToken: Mock<(token: string, userId: string) => unknown>;
};

export type FakeModelsSpies = {
  invokePlatform: Mock;
  invokePicked: Mock;
  admitPicks: Mock<
    (userId: string, picks: { provider: string; model: string }[]) => Promise<unknown[]>
  >;
};

export type FakePublicationSpies = {
  availability: Mock<() => Promise<string>>;
  enqueueForJob: Mock<() => Promise<number>>;
  cancelForJob: Resolving;
  cancelForClip: Resolving;
  purgeUser: Resolving;
};

export type FakeStoreSpies = {
  put: Mock;
  openRange: Mock;
  delete: Resolving;
};

export type FakeWorkspaceSpies = {
  removeJobFiles: Resolving;
  diskUsage: Mock<() => Promise<{ usedBytes: bigint; freeBytes: bigint }>>;
};

export type FakeRegistrySpies = {
  register: Mock;
  missingStages: Mock<() => string[]>;
};
