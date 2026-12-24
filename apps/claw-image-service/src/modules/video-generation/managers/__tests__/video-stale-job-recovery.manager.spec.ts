import { vi } from 'vitest';

import { safetySettingsStub } from '../../../content-safety/__tests__/fixtures/content-safety.fixture';
import { MEDIA_SETTING_KEYS } from '../../../tunable-settings/constants/media-setting-keys.constants';
import { VideoStaleJobRecoveryManager } from '../video-stale-job-recovery.manager';

describe('VideoStaleJobRecoveryManager', () => {
  let repository: { findStale: ReturnType<typeof vi.fn>; timeOutIfStale: ReturnType<typeof vi.fn> };
  let execution: { releaseAbandoned: ReturnType<typeof vi.fn> };
  let manager: VideoStaleJobRecoveryManager;

  beforeEach(() => {
    repository = {
      findStale: vi.fn().mockResolvedValue([
        { id: 'a', paygReservationId: 'res-a', providerOperationId: null, startedAt: null },
        { id: 'b', paygReservationId: null, providerOperationId: null, startedAt: null },
        { id: 'c', paygReservationId: 'res-c', providerOperationId: null, startedAt: null },
      ]),
      timeOutIfStale: vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false),
    };
    execution = { releaseAbandoned: vi.fn().mockResolvedValue(undefined) };
    manager = new VideoStaleJobRecoveryManager(
      repository as never,
      execution as never,
      safetySettingsStub({ [MEDIA_SETTING_KEYS.videoClipLeaseSeconds]: 45 }),
    );
  });

  it('times out orphans and releases the hold of only the rows it actually moved', async () => {
    const recovered = await manager.sweep(0);

    expect(recovered).toBe(2);
    expect(repository.timeOutIfStale).toHaveBeenCalledWith(
      'a',
      expect.any(Date),
      expect.objectContaining({ errorCode: 'VIDEO_GENERATION_INTERRUPTED' }),
    );
    // 'b' had no hold; 'c' was finished by its live process first (the write lost).
    expect(execution.releaseAbandoned).toHaveBeenCalledTimes(1);
    expect(execution.releaseAbandoned).toHaveBeenCalledWith('res-a', 'a');
  });

  it('leaves a job any vendor still keeps for the resume, while its hold has time', async () => {
    const kept = {
      id: 'omni',
      paygReservationId: 'res-o',
      providerOperationId: 'omni-job:v1_abc',
      startedAt: new Date(),
    };
    const grok = { ...kept, id: 'grok', providerOperationId: 'req-abc' };
    const lost = { ...kept, id: 'local', providerOperationId: 'omni:uuid' };
    const tooOld = { ...kept, id: 'old', startedAt: new Date(0) };
    repository.findStale.mockResolvedValue([kept, grok, lost, tooOld]);
    repository.timeOutIfStale.mockReset().mockResolvedValue(true);

    await manager.sweep(45_000);

    expect(repository.timeOutIfStale.mock.calls.map((call) => call[0])).toEqual(['local', 'old']);
  });

  it('never takes a row another live copy touched within the lease, at boot either', async () => {
    repository.findStale.mockResolvedValue([]);
    const before = Date.now();

    await manager.onApplicationBootstrap();
    manager.onModuleDestroy();

    const cutoff = repository.findStale.mock.calls[0]![0] as Date;
    expect(before - cutoff.getTime()).toBeGreaterThanOrEqual(45_000 - 5);
  });

  it('is single-flight and never throws', async () => {
    repository.findStale.mockRejectedValue(new Error('db down'));

    await expect(manager.sweep(0)).resolves.toBe(0);
  });
});
