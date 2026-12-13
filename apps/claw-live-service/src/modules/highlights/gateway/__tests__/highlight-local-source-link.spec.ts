// The in-process adapter (LIVE_ROLE=all): the same manager as the gateway route, no HTTP, and any failure is "no answer".

import { HighlightLocalSourceLinkService } from '../services/highlight-local-source-link.service';

const manager = { ready: vi.fn(), link: vi.fn() };
const lease = { jobId: 'job1', generation: 3, owner: 'w' };
const signal = new AbortController().signal;
const service = (): HighlightLocalSourceLinkService =>
  new HighlightLocalSourceLinkService(manager as never);

beforeEach(() => {
  manager.ready.mockReset();
  manager.link.mockReset();
});

describe('HighlightLocalSourceLinkService', () => {
  it('asks the manager with the job lease', async () => {
    manager.ready.mockResolvedValue({ ready: true });
    expect(await service().isReady(lease, signal)).toBe(true);
    expect(manager.ready).toHaveBeenCalledWith({ lease });
    const link = { url: 'https://files.fastsaver.io/a.mp4', extension: 'mp4', height: 720 };
    manager.link.mockResolvedValue({ link });
    expect(await service().link(lease, 720, signal)).toEqual(link);
    expect(manager.link).toHaveBeenCalledWith({ lease, maxHeight: 720 }, signal);
  });

  it('is false and null when the manager refuses or fails', async () => {
    manager.ready.mockRejectedValue(new Error('the lease is not held'));
    expect(await service().isReady(lease, signal)).toBe(false);
    manager.link.mockResolvedValue({ link: null });
    expect(await service().link(lease, 720, signal)).toBeNull();
    manager.link.mockRejectedValue(new Error('redis down'));
    expect(await service().link(lease, 720, signal)).toBeNull();
  });
});
