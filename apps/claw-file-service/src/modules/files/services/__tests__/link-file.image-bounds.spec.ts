import sharp, { type Sharp } from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LinkFileFormat, LinkFileResultCode, Permission } from '@claw/shared-types';

import { downloadLink } from '../../../../common/utilities/link-download.utility';
import { wholeFileMemoryBudget } from '../../../../common/utilities/whole-file-memory-budget.utility';
import { fileSlots } from '../../__tests__/support/file-slots.helper';
import { LinkFileService } from '../link-file.service';

vi.mock('../../../../common/utilities/link-download.utility', () => ({ downloadLink: vi.fn() }));

const URL_OF_IMAGE = 'https://example.com/a.png';

function png(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#336699' } })
    .png()
    .toBuffer();
}

function setup(overrides: Record<string, number> = {}) {
  const stored: Buffer[] = [];
  const files = {
    scanBeforeUse: vi.fn(),
    createInternalFile: vi.fn(
      async (body: { filename: string; mimeType: string; contentBase64: string }) => {
        const bytes = Buffer.from(body.contentBase64, 'base64');
        stored.push(bytes);
        return { id: 'out-1', ...body, sizeBytes: bytes.length };
      },
    ),
  };
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      overrides[definition.key] ?? definition.default,
  };
  const entitlements = {
    getEntitlements: vi.fn(async () => ({ isAdmin: false, permissions: [Permission.FILES_USE] })),
  };
  const service = new LinkFileService(
    files as never,
    settings as never,
    entitlements as never,
    fileSlots(entitlements),
  );
  return { service, stored };
}

async function deliver(
  source: Buffer,
  request: { format?: LinkFileFormat; resize?: { width?: number; height?: number } },
  overrides: Record<string, number> = {},
) {
  vi.mocked(downloadLink).mockResolvedValue({
    ok: true,
    buffer: source,
    contentType: 'image/png',
    finalUrl: URL_OF_IMAGE,
    dispositionName: '',
  });
  const { service, stored } = setup(overrides);
  const result = await service.deliver({
    userId: 'u1',
    url: URL_OF_IMAGE,
    format: request.format ?? LinkFileFormat.ORIGINAL,
    ...(request.resize === undefined ? {} : { resize: request.resize }),
  });
  const size = stored[0] === undefined ? undefined : await sharp(stored[0]).metadata();
  return { result, size };
}

describe('LinkFileService: a converted or resized picture is bounded', () => {
  beforeEach(() => {
    vi.mocked(downloadLink).mockReset();
    vi.restoreAllMocks();
  });

  it('bounds the side that was not asked for', async () => {
    const { size } = await deliver(await png(1, 20), { resize: { width: 1000 } });

    expect(size?.width).toBeLessThanOrEqual(10_000);
    expect(size?.height).toBeLessThanOrEqual(10_000);
  });

  it('bounds the total pixels, keeping the shape', async () => {
    const { size } = await deliver(
      await png(100, 50),
      { resize: { width: 4000 } },
      { 'file.link.maxImageMegapixels': 1 },
    );

    const width = size?.width ?? 0;
    const height = size?.height ?? 0;
    expect(width * height).toBeLessThanOrEqual(1_000_000);
    expect(width).toBeGreaterThan(1000);
    expect(width / height).toBeCloseTo(2, 1);
  });

  it('refuses to re-encode a picture over the pixel limit, and stores nothing', async () => {
    const { result, size } = await deliver(
      await png(2000, 1000),
      { format: LinkFileFormat.JPG },
      { 'file.link.maxImageMegapixels': 1 },
    );

    expect(result.code).toBe(LinkFileResultCode.TOO_LARGE);
    expect(size).toBeUndefined();
  });

  it('converts inside the shared memory budget, weighed by the pixels it decodes', async () => {
    const run = vi.spyOn(wholeFileMemoryBudget, 'run');

    await deliver(await png(1000, 1000), { format: LinkFileFormat.JPG });

    expect(run.mock.calls.some(([bytes]) => bytes >= 4_000_000)).toBe(true);
  });

  it('gives the conversion a time limit', async () => {
    const timeout = vi.spyOn(Object.getPrototypeOf(sharp()) as Sharp, 'timeout');

    await deliver(await png(4, 4), { format: LinkFileFormat.JPG });

    expect(timeout).toHaveBeenCalledWith({ seconds: 30 });
  });
});

describe('LinkFileService: the reviewed case', () => {
  it('a 2x2000 picture asked 10000 wide stays inside both limits', async () => {
    const { size } = await deliver(await png(2, 2000), { resize: { width: 10_000 } });

    expect(size?.height).toBeLessThanOrEqual(10_000);
    expect((size?.width ?? 0) * (size?.height ?? 0)).toBeLessThanOrEqual(40_000_000);
  });
});
