import { type Mock, vi } from 'vitest';
import { BinaryService } from '../services/binary.service';

describe('BinaryService hydrate (legacy installs are not reported as installed)', () => {
  const verified = { binaryPath: '/bin/llama-server', version: 'b9095', platform: 'linux-x64-cpu' };

  function build(findVerifiedActive: Mock): BinaryService {
    const installer = { findVerifiedActive, ensureInstalled: vi.fn() };
    return new BinaryService(installer as never, { binaryInstalled: vi.fn() } as never);
  }

  it('reports the install as present when the stored row matches the pinned digest', async () => {
    const service = build(vi.fn().mockResolvedValue(verified));

    await (service as never as { hydrateFromDb: () => Promise<void> }).hydrateFromDb();

    expect(service.snapshot()).toEqual({
      installed: true,
      version: 'b9095',
      platform: 'linux-x64-cpu',
      path: '/bin/llama-server',
    });
  });

  it('reports nothing installed for a legacy row, so the unverified file is never spawned', async () => {
    const service = build(vi.fn().mockResolvedValue(null));

    await (service as never as { hydrateFromDb: () => Promise<void> }).hydrateFromDb();

    expect(service.snapshot()).toEqual({
      installed: false,
      version: null,
      platform: null,
      path: null,
    });
  });

  it('keeps the service up when the lookup fails', async () => {
    const service = build(vi.fn().mockRejectedValue(new Error('db down')));

    await (service as never as { hydrateFromDb: () => Promise<void> }).hydrateFromDb();

    expect(service.snapshot().installed).toBe(false);
  });
});
