// The worker's adapter over the gateway for the paid fetch (ADR-302): exactly what it sends, and that anything but
// a lost lease is "no answer" so the stage keeps its own original error.

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_SOURCE_LINK_TIMEOUT_MS,
} from '../../gateway/constants/highlight-gateway.constants';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';
import { HighlightRemoteSourceLinkService } from '../services/highlight-remote-source-link.service';

const gateway = { call: vi.fn() };
const lease = { jobId: 'job1', generation: 3, owner: 'w', extra: 'never sent' };
const signal = new AbortController().signal;
const service = (): HighlightRemoteSourceLinkService =>
  new HighlightRemoteSourceLinkService(gateway as never);

beforeEach(() => {
  gateway.call.mockReset();
});

describe('isReady', () => {
  it('sends the three lease fields to the ready route and returns its answer', async () => {
    gateway.call.mockResolvedValue({ ready: true });
    expect(await service().isReady(lease, signal)).toBe(true);
    expect(gateway.call).toHaveBeenCalledWith(
      HIGHLIGHT_GATEWAY_PATHS.sourceFetchReady,
      { lease: { jobId: 'job1', generation: 3, owner: 'w' } },
      expect.anything(),
      expect.objectContaining({ signal }),
    );
  });

  it('is false when the gateway gives no usable answer', async () => {
    gateway.call.mockRejectedValue(new HighlightGatewayUnavailableError(503));
    expect(await service().isReady(lease, signal)).toBe(false);
  });

  it('lets a lost lease through', async () => {
    gateway.call.mockRejectedValue(new HighlightLeaseLostError());
    await expect(service().isReady(lease, signal)).rejects.toBeInstanceOf(HighlightLeaseLostError);
  });
});

describe('link', () => {
  it('sends the lease and the height, waits longer than the vendor call may take, and returns the link', async () => {
    const link = { url: 'https://files.fastsaver.io/a.mp4', extension: 'mp4', height: 720 };
    gateway.call.mockResolvedValue({ link });
    expect(await service().link(lease, 720, signal)).toEqual(link);
    expect(gateway.call).toHaveBeenCalledWith(
      HIGHLIGHT_GATEWAY_PATHS.sourceLink,
      { lease: { jobId: 'job1', generation: 3, owner: 'w' }, maxHeight: 720 },
      expect.anything(),
      { timeoutMs: HIGHLIGHT_GATEWAY_SOURCE_LINK_TIMEOUT_MS, signal },
    );
  });

  it('is null when the API has none, or the gateway gives no usable answer', async () => {
    gateway.call.mockResolvedValue({ link: null });
    expect(await service().link(lease, 720, signal)).toBeNull();
    gateway.call.mockRejectedValue(new HighlightGatewayUnavailableError(null));
    expect(await service().link(lease, 720, signal)).toBeNull();
  });

  it('lets a lost lease through', async () => {
    gateway.call.mockRejectedValue(new HighlightLeaseLostError());
    await expect(service().link(lease, 720, signal)).rejects.toBeInstanceOf(
      HighlightLeaseLostError,
    );
  });
});
