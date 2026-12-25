import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import * as roles from '../../../../common/utilities/live-role.utility';
import * as scanPlan from '../../../highlights/upload-check/utilities/highlight-upload-check-plan.utility';
import { ProcessHealthService } from '../process-health.service';

// Contract with health-service DEPENDENCY_PROBES: `services.videoDownloader` and `services.highlightWorker`.
describe('ProcessHealthService', () => {
  const downloader = { ping: vi.fn() };
  const repository = { read: vi.fn() };
  const service = new ProcessHealthService(downloader as never, repository as never);
  const row = (ageMs: number): object => ({
    reachable: false,
    signatureBuiltAt: null,
    checkedAt: new Date(Date.now() - ageMs),
  });

  beforeEach(() => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({} as never);
    vi.spyOn(roles, 'currentRoleRunsHighlightEngine').mockReturnValue(false);
    vi.spyOn(scanPlan, 'highlightUploadScanMaySkip').mockReturnValue(false);
    downloader.ping.mockReset().mockResolvedValue(true);
    repository.read.mockReset().mockResolvedValue(row(1_000));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports both processes up: the downloader answers and the worker row is fresh', async () => {
    await expect(service.report(true)).resolves.toEqual({
      videoDownloader: 'up',
      highlightWorker: 'up',
    });
  });

  it('reports the downloader down when it does not answer', async () => {
    downloader.ping.mockResolvedValue(false);

    await expect(service.report(true)).resolves.toMatchObject({ videoDownloader: 'down' });
  });

  it('reports the downloader disabled when none is configured', async () => {
    downloader.ping.mockResolvedValue(null);

    await expect(service.report(true)).resolves.toMatchObject({ videoDownloader: 'disabled' });
  });

  it.each([
    ['stale', row(6 * 60_000)],
    ['missing', null],
    ['from the future', row(-10 * 60_000)],
  ])('reports the worker down when its row is %s', async (_name, record) => {
    repository.read.mockResolvedValue(record);

    await expect(service.report(true)).resolves.toMatchObject({ highlightWorker: 'down' });
  });

  it('reports the worker up without reading a row when this process runs the engine', async () => {
    vi.spyOn(roles, 'currentRoleRunsHighlightEngine').mockReturnValue(true);

    await expect(service.report(true)).resolves.toMatchObject({ highlightWorker: 'up' });
    expect(repository.read).not.toHaveBeenCalled();
  });

  it('reports the worker disabled when no scanner heartbeat is written here', async () => {
    vi.spyOn(scanPlan, 'highlightUploadScanMaySkip').mockReturnValue(true);

    await expect(service.report(true)).resolves.toMatchObject({ highlightWorker: 'disabled' });
  });

  it('leaves the worker out, never down, when the database is down or the row is unreadable', async () => {
    await expect(service.report(false)).resolves.toEqual({ videoDownloader: 'up' });
    repository.read.mockRejectedValue(new Error('timeout'));
    await expect(service.report(true)).resolves.toEqual({ videoDownloader: 'up' });
  });
});
