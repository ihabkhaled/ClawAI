import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../../enums/platform-content-provenance.enum';
import { PlatformContentStatus } from '../../enums/platform-content-status.enum';
import type {
  PlatformContentAdapter,
  PlatformContentRecord,
} from '../../types/platform-content.types';
import { PlatformContentService } from '../platform-content.service';

const live = (extra: Partial<PlatformContentRecord> = {}): PlatformContentRecord => ({
  platform: 'Demo',
  canonicalUrl: 'https://demo.example/p/1',
  kind: PlatformContentKind.POST,
  title: 'T',
  comments: [],
  provenance: PlatformContentProvenance.LIVE,
  warnings: [],
  ...extra,
});

const block = (reason: PlatformContentBlockedReason) => ({
  blocked: true as const,
  reason,
  message: 'no',
});

describe('PlatformContentService', () => {
  const read = vi.fn();
  const adapter: PlatformContentAdapter = {
    id: 'demo',
    hosts: ['demo.example'],
    match: (url) =>
      url.hostname === 'demo.example'
        ? {
            platform: 'Demo',
            canonicalUrl: 'https://demo.example/p/1',
            kind: PlatformContentKind.POST,
            params: {},
          }
        : null,
    read,
  };
  const enabled = vi.fn();
  const archived = vi.fn();
  const snippet = vi.fn();
  const createContext = vi.fn(() => ({
    signal: new AbortController().signal,
    fetchPublic: vi.fn(),
  }));
  const service = new PlatformContentService(
    [adapter],
    { isEnabled: enabled } as never,
    { createContext } as never,
    { archived, snippet } as never,
  );
  const ask = () => service.read({ url: 'https://demo.example/p/1', userId: 'u1' });

  beforeEach(() => {
    for (const fn of [read, enabled, archived, snippet, createContext]) {
      fn.mockReset();
    }
    createContext.mockImplementation(() => ({
      signal: new AbortController().signal,
      fetchPublic: vi.fn(),
    }));
    enabled.mockResolvedValue(true);
    archived.mockResolvedValue(null);
    snippet.mockResolvedValue(null);
  });

  it('returns the live record and never touches the fallbacks', async () => {
    read.mockResolvedValue(live());
    const out = await ask();
    expect(out).toMatchObject({ status: PlatformContentStatus.OK, record: { provenance: 'live' } });
    expect(archived).not.toHaveBeenCalled();
    expect(snippet).not.toHaveBeenCalled();
  });

  it('caps the comments at 20 whatever the adapter returned', async () => {
    read.mockResolvedValue(
      live({ comments: Array.from({ length: 45 }, (_, i) => ({ text: `c${String(i)}` })) }),
    );
    const out = await ask();
    expect(out.status === PlatformContentStatus.OK && out.record.comments).toHaveLength(20);
  });

  it('blocked -> archive wins over snippet', async () => {
    read.mockResolvedValue(block(PlatformContentBlockedReason.LOGIN_WALL));
    archived.mockResolvedValue(live({ provenance: PlatformContentProvenance.ARCHIVED }));
    const out = await ask();
    expect(out).toMatchObject({ status: 'ok', record: { provenance: 'archived' } });
    expect(snippet).not.toHaveBeenCalled();
  });

  it('blocked -> no archive -> snippet', async () => {
    read.mockResolvedValue(block(PlatformContentBlockedReason.FORBIDDEN));
    snippet.mockResolvedValue(live({ provenance: PlatformContentProvenance.SNIPPET }));
    const out = await ask();
    expect(out).toMatchObject({ status: 'ok', record: { provenance: 'snippet' } });
    expect(archived.mock.invocationCallOrder[0]).toBeLessThan(
      snippet.mock.invocationCallOrder[0] ?? 0,
    );
    expect(snippet).toHaveBeenCalledWith('u1', expect.objectContaining({ platform: 'Demo' }));
  });

  it('blocked -> nothing -> an honest refusal naming platform and reason', async () => {
    read.mockResolvedValue(block(PlatformContentBlockedReason.CAPTCHA));
    const out = await ask();
    expect(out).toMatchObject({ status: 'blocked', platform: 'Demo', reason: 'captcha' });
    const message = out.status === PlatformContentStatus.BLOCKED ? out.message : '';
    expect(message).toContain('Demo');
    expect(message).toContain('captcha');
  });

  it('a scanner refusal is final: no archive, no snippet', async () => {
    read.mockResolvedValue(block(PlatformContentBlockedReason.SCAN_REFUSED));
    const out = await ask();
    expect(out).toMatchObject({ status: 'blocked', reason: 'scan-refused' });
    expect(archived).not.toHaveBeenCalled();
    expect(snippet).not.toHaveBeenCalled();
  });

  it('an adapter that throws is a block, not a crash', async () => {
    read.mockRejectedValue(new Error('boom'));
    expect(await ask()).toMatchObject({ status: 'blocked', reason: 'unavailable' });
  });

  it('switch off: nothing is read', async () => {
    enabled.mockResolvedValue(false);
    expect(await ask()).toMatchObject({ status: PlatformContentStatus.DISABLED });
    expect(read).not.toHaveBeenCalled();
    expect(createContext).not.toHaveBeenCalled();
  });

  it.each([
    'https://other.example/x',
    'ftp://demo.example/p/1',
    'https://u:p@demo.example/p/1',
    'junk',
  ])('%s is unsupported and reads nothing', async (url) => {
    expect(await service.read({ url, userId: 'u1' })).toMatchObject({
      status: PlatformContentStatus.UNSUPPORTED,
    });
    expect(read).not.toHaveBeenCalled();
  });
});
