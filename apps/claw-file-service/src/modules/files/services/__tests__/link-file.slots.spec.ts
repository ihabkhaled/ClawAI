// Which files of the link path take a daily slot, and that one asked file never takes two. The slot rules, the
// conversion and the packing are real; the download, the store and auth-service are not.
import { once } from 'node:events';

import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkFileFormat, LinkFileResultCode } from '@claw/shared-types';

import {
  PAGE_READ_MAX_WAIT_MS,
  PAGE_READ_SLOTS,
  WHOLE_FILE_MEMORY_BUDGET_BYTES,
} from '../../../../common/constants/whole-file-memory.constants';
import { FileSecurityRefusalException } from '../../../../common/errors';
import { downloadLink } from '../../../../common/utilities/link-download.utility';
import {
  pageReadSlots,
  wholeFileMemoryBudget,
} from '../../../../common/utilities/whole-file-memory-budget.utility';
import { FakeEntitlements } from '../../../file-transform/__tests__/support/transform-app.helper';
import { fileSlots } from '../../__tests__/support/file-slots.helper';
import type { DeliverFileDto } from '../../dto/deliver-file.dto';
import { LinkFileService } from '../link-file.service';

vi.mock('../../../../common/utilities/link-download.utility', () => ({ downloadLink: vi.fn() }));

const PAGE = `<!doctype html><html><head><title>Solar</title></head><body><article><h1>Solar</h1>
<p>${'Solar panels turn sunlight into electricity for homes and factories. '.repeat(8)}</p>
</article></body></html>`;
const slot = { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 };
const KEY = 'file:message-1:0:0';

let auth: FakeEntitlements;
let redis: Map<string, string>;
let stored: string[];
let service: LinkFileService;
let store: ReturnType<typeof vi.fn>;

const ask = (format: LinkFileFormat, extra: Partial<DeliverFileDto> = {}): DeliverFileDto => ({
  userId: 'u1',
  url: 'https://example.com/a',
  format,
  reservation: slot,
  ...extra,
});
const serve = (buffer: Buffer, contentType: string): void => {
  vi.mocked(downloadLink).mockResolvedValue({
    ok: true,
    buffer,
    contentType,
    finalUrl: 'https://example.com/a',
    dispositionName: '',
  });
};

beforeEach(async () => {
  auth = new FakeEntitlements();
  redis = new Map();
  stored = [];
  store = vi.fn(async (body: { filename: string; mimeType: string; contentBase64: string }) => {
    stored.push(body.filename);
    return {
      id: `out-${String(stored.length)}`,
      ...body,
      sizeBytes: Buffer.from(body.contentBase64, 'base64').length,
    };
  });
  const files = { scanBeforeUse: vi.fn(async () => {}), createInternalFile: store };
  service = new LinkFileService(
    files as never,
    { get: (definition: { default: unknown }) => definition.default } as never,
    auth as never,
    fileSlots(auth, redis),
  );
  serve(
    await sharp({ create: { width: 4, height: 3, channels: 3, background: '#f00' } })
      .png()
      .toBuffer(),
    'image/png',
  );
});

describe('the daily slot of a link file', () => {
  it.each([
    ['another image format', LinkFileFormat.JPG],
    ['a resized picture', LinkFileFormat.ORIGINAL],
    ['a ZIP of it', LinkFileFormat.ZIP],
  ])('counts one for %s', async (_name, format) => {
    const resize = format === LinkFileFormat.ORIGINAL ? { resize: { width: 2 } } : {};
    const result = await service.deliver(ask(format, resize));

    expect(result.code).toBe(LinkFileResultCode.DELIVERED);
    expect([...auth.holds]).toEqual([[KEY, 'CONSUMED']]);
  });

  it('counts one for the words of a page', async () => {
    serve(Buffer.from(PAGE), 'text/html');
    expect((await service.deliver(ask(LinkFileFormat.MD))).code).toBe(LinkFileResultCode.DELIVERED);
    expect([...auth.holds]).toEqual([[KEY, 'CONSUMED']]);
  });

  it('counts nothing for the bytes as they are, or for text the renderer still has to lay out', async () => {
    await service.deliver(ask(LinkFileFormat.ORIGINAL));
    serve(Buffer.from(PAGE), 'text/html');
    const text = await service.deliver(ask(LinkFileFormat.PDF));

    expect(text.code).toBe(LinkFileResultCode.RENDER_NEEDED);
    expect(auth.reserved).toEqual([]);
  });

  it('counts nothing for the input of a later step', async () => {
    const result = await service.deliver(ask(LinkFileFormat.JPG, { reservation: null }));

    expect(result.code).toBe(LinkFileResultCode.DELIVERED);
    expect(auth.reserved).toEqual([]);
  });

  it('answers a repeat with the same file, made and counted once', async () => {
    const made = await service.deliver(ask(LinkFileFormat.JPG));

    expect(await service.deliver(ask(LinkFileFormat.JPG))).toEqual(made);
    expect(stored).toHaveLength(1);
    expect([...auth.holds]).toEqual([[KEY, 'CONSUMED']]);
  });

  it('an older caller that names no slot is counted, each time once', async () => {
    const { reservation: _, ...old } = ask(LinkFileFormat.JPG);
    await service.deliver(old);
    await service.deliver(old);

    expect([...auth.holds.values()]).toEqual(['CONSUMED', 'CONSUMED']);
  });

  it('gives the slot back when the file could not be made or stored', async () => {
    store.mockRejectedValueOnce(new Error('disk full'));

    expect((await service.deliver(ask(LinkFileFormat.JPG))).output).toBeUndefined();
    expect([...auth.holds]).toEqual([[KEY, 'RELEASED']]);
    expect(auth.reasons).toEqual([undefined]);
  });

  it.each([
    ['never got the file: our outage', true, 'BUSY'],
    ['died on the file: a failed file', false, undefined],
  ])('refuses a file whose scanner %s', async (_name, neverReached, reason) => {
    store.mockRejectedValueOnce(
      new FileSecurityRefusalException(
        'scanner',
        'ANTIVIRUS_UNAVAILABLE',
        503,
        ['antivirus_unavailable'],
        neverReached,
      ),
    );

    const result = await service.deliver(ask(LinkFileFormat.JPG));

    expect(result.code).toBe(LinkFileResultCode.SCANNER_UNAVAILABLE);
    expect(result.output).toBeUndefined();
    expect([...auth.holds]).toEqual([[KEY, 'RELEASED']]);
    expect(auth.reasons).toEqual([reason]);
  });

  it('a stopped request is given back, not counted as a failed file', async () => {
    const stop = new AbortController();
    stop.abort();

    expect((await service.deliver(ask(LinkFileFormat.JPG), stop.signal)).output).toBeUndefined();
    expect([...auth.holds]).toEqual([[KEY, 'RELEASED']]);
    expect(auth.reasons).toEqual(['CANCELLED']);
    expect(stored).toEqual([]);
  });

  // Above 1 MiB of pixels, so its conversion takes a place in the shared memory budget.
  const picture = (): Promise<Buffer> =>
    sharp({ create: { width: 600, height: 600, channels: 3, background: 'red' } })
      .png()
      .toBuffer();

  it.each([
    [
      'picture',
      LinkFileFormat.JPG,
      'image/png',
      wholeFileMemoryBudget,
      [WHOLE_FILE_MEMORY_BUDGET_BYTES],
    ],
    ['page', LinkFileFormat.MD, 'text/html', pageReadSlots, Array<number>(PAGE_READ_SLOTS).fill(1)],
  ])(
    'a stopped request leaves the line for a %s at once',
    async (what, format, type, line, held) => {
      serve(what === 'page' ? Buffer.from(PAGE) : await picture(), type);
      const others = new AbortController();
      const busy = held.map((weight) => line.run(weight, () => once(others.signal, 'abort')));
      const stop = new AbortController();
      const asked = service.deliver(ask(format), stop.signal);
      await vi.waitFor(() => expect(line.queued).toBe(1));

      stop.abort();

      await vi.waitFor(() => expect(line.queued).toBe(0));
      expect((await asked).output).toBeUndefined();
      expect(auth.reasons).toEqual(['CANCELLED']);
      others.abort();
      await Promise.all(busy);
    },
  );

  it('a page that waited for a reader in vain is not a failed file, one that cannot be read is', async () => {
    serve(Buffer.from(PAGE), 'text/html');
    const others = new AbortController();
    const readers = Array.from({ length: PAGE_READ_SLOTS }, () =>
      pageReadSlots.run(1, () => once(others.signal, 'abort')),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const asked = service.deliver(ask(LinkFileFormat.MD));
    await vi.waitFor(() => expect(pageReadSlots.queued).toBe(1));
    await vi.advanceTimersByTimeAsync(PAGE_READ_MAX_WAIT_MS);
    vi.useRealTimers();

    expect((await asked).code).toBe(LinkFileResultCode.BUSY);
    expect([...auth.holds]).toEqual([[KEY, 'RELEASED']]);
    expect(auth.reasons).toEqual(['BUSY']);
    others.abort();
    await Promise.all(readers);

    serve(Buffer.from('<html><body></body></html>'), 'text/html');
    expect((await service.deliver(ask(LinkFileFormat.MD))).code).toBe(
      LinkFileResultCode.UNREADABLE,
    );
    expect(auth.reasons).toEqual(['BUSY', undefined]);
  });

  it('makes nothing when the plan allows no more, and says the numbers', async () => {
    auth.denied = { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 20, limit: 20, window: 'DAY' };

    expect(await service.deliver(ask(LinkFileFormat.JPG))).toMatchObject({
      code: LinkFileResultCode.BUSY,
      planLimit: { used: 20, limit: 20, window: 'DAY' },
    });
    expect(stored).toEqual([]);
  });

  it('does not make a file a second time while the first run works, or when its answer is gone', async () => {
    auth.holds.set(KEY, 'RESERVED');
    expect((await service.deliver(ask(LinkFileFormat.JPG))).code).toBe(LinkFileResultCode.BUSY);

    auth.holds.set(KEY, 'CONSUMED');
    expect((await service.deliver(ask(LinkFileFormat.JPG))).code).toBe(LinkFileResultCode.FAILED);
    expect(stored).toEqual([]);
  });
});
