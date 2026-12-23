import { readFile, writeFile } from 'node:fs/promises';

import { imageEngineSettings, settingValues } from '@claw/shared-convert';
import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
  FileQuality,
} from '@claw/shared-types';
import { PDFDocument } from 'pdf-lib';
import sharp, { type Sharp } from 'sharp';

import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { testJob } from '../../../core/testing/job.fixture';
import { createImageEngine } from '../image.engine';
import type { ToolRunner } from '../image.types';

/** Faults found by sending real files to the worker (scripts/qa/file-studio/cases/images.mjs). */
type Source = { format: FileFormat; content: Buffer | string };

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function convert(
  inputs: readonly Source[],
  outputFormat: FileFormat,
  ops: readonly FileOp[] = [],
  run?: ToolRunner,
): Promise<FileJobResult> {
  const made = await testJob({ engine: FileEngineId.IMAGE, inputs, outputFormat, ops });
  disposers.push(made.dispose);
  return createImageEngine(settingValues(imageEngineSettings), run).run(made.job);
}

async function outputOf(result: FileJobResult): Promise<Buffer> {
  if (!result.ok) {
    throw new Error(`${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  return readFile(result.outputs[0].path);
}
const notesOf = (result: FileJobResult): readonly FileLossNote[] =>
  result.ok ? (result.lossNotes ?? []) : [];

const RED = '#dc1e1e';
const BLUE = '#2846d2';
const plain = (background = RED, width = 60, height = 40): Sharp =>
  sharp({ create: { width, height, channels: 3, background } });
/** Blue on the left, red on the right. */
const halves = (): Sharp =>
  plain(RED).composite([
    {
      input: { create: { width: 30, height: 40, channels: 3, background: BLUE } },
      left: 0,
      top: 0,
    },
  ]);
/** The same busy picture every time. */
const noise = (side = 300): Sharp => {
  let seed = 7;
  const pixels = Array.from({ length: side * side * 3 }, () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed % 256;
  });
  return sharp(Buffer.from(pixels), { raw: { width: side, height: side, channels: 3 } });
};
async function pixelAt(data: Buffer, x: number, y: number, page = 0): Promise<number[]> {
  const { data: raw, info } = await sharp(data, { page })
    .keepIccProfile()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [...raw.subarray(at, at + 3)];
}
const isRed = ([r = 0, g = 0, b = 0]: number[]): boolean =>
  Math.abs(r - 220) < 12 && Math.abs(g - 30) < 12 && Math.abs(b - 30) < 12;

async function animation(frames: readonly Sharp[]): Promise<Buffer> {
  const pages = await Promise.all(frames.map((frame) => frame.png().toBuffer()));
  return sharp(pages, { join: { animated: true } })
    .gif({ delay: [100, 300], loop: 3 })
    .toBuffer();
}

describe('pictures as people really have them', () => {
  it.each([
    [FileFormat.PNG, 'jpeg'],
    [FileFormat.JPG, 'webp'],
    [FileFormat.BMP, 'png'],
  ] as const)('reads a picture called %s that is really a %s', async (format, real) => {
    const content = await plain().toFormat(real).toBuffer();
    const data = await outputOf(await convert([{ format, content }], FileFormat.WEBP));
    expect((await sharp(data).metadata()).width).toBe(60);
  });

  it('does not say transparency was lost when nothing was transparent', async () => {
    const content = await plain().ensureAlpha().png().toBuffer();
    const result = await convert([{ format: FileFormat.PNG, content }], FileFormat.JPG);
    expect(notesOf(result)).toEqual([FileLossNote.QUALITY]);
  });

  it('says so when only the first frame of an animated png is left', async () => {
    const still = await plain().png().toBuffer();
    // An animation control chunk right after the header chunk makes it an animated PNG.
    const control = Buffer.alloc(20);
    control.writeUInt32BE(8, 0);
    control.write('acTL', 4);
    control.writeUInt32BE(2, 8);
    const { crc32 } = await import('node:zlib');
    control.writeUInt32BE(crc32(control.subarray(4, 16)), 16);
    const content = Buffer.concat([still.subarray(0, 33), control, still.subarray(33)]);
    const result = await convert([{ format: FileFormat.PNG, content }], FileFormat.WEBP);
    expect(notesOf(result)).toContain(FileLossNote.ANIMATION);
  });

  it('does not turn a portrait phone photo twice', async () => {
    // heif-convert already turned the pixels but leaves the camera's "turn me" tag behind.
    const decoded = await halves().withMetadata({ orientation: 6 }).png().toBuffer();
    const run: ToolRunner = async (_tool, args) => {
      await writeFile(args[1] ?? '', decoded);
      return { status: ToolStatus.OK, exitCode: 0, stdout: Buffer.alloc(0), stderr: '' };
    };
    const heic = {
      format: FileFormat.HEIC,
      content: Buffer.from('000000186674797068656963000000006d69663168656963', 'hex'),
    };
    const keep: FileOp = { type: FileOpType.METADATA, keep: true };
    for (const ops of [[], [keep]]) {
      const data = await outputOf(await convert([heic], FileFormat.JPG, ops, run));
      const meta = await sharp(data).metadata();
      expect([meta.width, meta.height, meta.orientation ?? 1]).toEqual([60, 40, 1]);
    }
  });
});

describe('colours', () => {
  it.each([FileFormat.GIF, FileFormat.PDF])(
    'keeps the colours of a wide-gamut photo in a %s, which carries no profile',
    async (format) => {
      const srgb = await plain().png().toBuffer();
      const content = await sharp(srgb).withIccProfile('p3').png().toBuffer();
      expect(isRed(await pixelAt(content, 5, 5))).toBe(false);
      const data = await outputOf(await convert([{ format: FileFormat.PNG, content }], format));
      if (format === FileFormat.GIF) {
        expect(await pixelAt(data, 5, 5)).toSatisfy(isRed);
        return;
      }
      const { getDocument, OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const task = getDocument({ data: new Uint8Array(data), verbosity: 0 });
      const page = await (await task.promise).getPage(1);
      const list = await page.getOperatorList();
      const drawn = list.argsArray[list.fnArray.indexOf(OPS.paintImageXObject)] as [string];
      const image = await new Promise<{ data: Uint8Array }>((resolve) => {
        page.objs.get(drawn[0], resolve);
      });
      await task.destroy();
      expect([...image.data.subarray(0, 3)]).toSatisfy(isRed);
    },
  );

  it('keeps the colours of a transparent picture in a small tiff, on white', async () => {
    const see = { create: { width: 60, height: 40, channels: 4, background: '#0000' } } as const;
    const right = await plain(RED, 30, 40).png().toBuffer();
    const content = await sharp(see)
      .composite([{ input: right, left: 30, top: 0 }])
      .png()
      .toBuffer();
    const result = await convert([{ format: FileFormat.PNG, content }], FileFormat.TIFF, [
      { type: FileOpType.COMPRESS, targetBytes: 5000 },
    ]);
    const data = await outputOf(result);
    expect(await pixelAt(data, 55, 20)).toSatisfy(isRed);
    expect(await pixelAt(data, 5, 20)).toEqual([255, 255, 255]);
    expect(notesOf(result)).toContain(FileLossNote.TRANSPARENCY);
  });
});

describe('metadata', () => {
  it.each([FileFormat.TIFF, FileFormat.GIF, FileFormat.BMP])(
    'says so when a %s cannot hold what it was asked to keep',
    async (format) => {
      const content = await plain()
        .withExif({ IFD0: { Make: 'Phone' } })
        .jpeg()
        .toBuffer();
      const result = await convert([{ format: FileFormat.JPG, content }], format, [
        { type: FileOpType.METADATA, keep: true },
      ]);
      expect(notesOf(result)).toContain(FileLossNote.METADATA);
    },
  );
});

describe('animations', () => {
  it.each([
    [90, [40, 60]],
    [180, [60, 40]],
  ] as const)('turns every frame by %i degrees and keeps the timing', async (degrees, size) => {
    const content = await animation([halves(), plain(BLUE)]);
    const data = await outputOf(
      await convert([{ format: FileFormat.GIF, content }], FileFormat.GIF, [
        { type: FileOpType.ROTATE, degrees },
      ]),
    );
    const meta = await sharp(data, { animated: true }).metadata();
    expect([meta.width, meta.pageHeight]).toEqual(size);
    expect([meta.pages, meta.delay, meta.loop]).toEqual([2, [100, 300], 3]);
    // The right half is at the bottom after a quarter turn and on the left after a half turn.
    expect(await pixelAt(data, 5, degrees === 90 ? 55 : 20)).toSatisfy(isRed);
    expect(await pixelAt(data, 5, 5, 1)).not.toSatisfy(isRed);
  });

  it('makes a busy gif smaller, more at a lower quality', async () => {
    const soft = (turn: number): Sharp => {
      const colour = (x: number, y: number): number[] =>
        [x + turn, y - turn, x + y].map((at) => 128 + 100 * Math.sin(at / 25));
      const pixels = Array.from({ length: 160 * 120 }, (_, at) => colour(at % 160, at / 160));
      return sharp(Buffer.from(pixels.flat()), { raw: { width: 160, height: 120, channels: 3 } });
    };
    const content = await animation([soft(0), soft(8), soft(16)]);
    const sizes = await Promise.all(
      [FileQuality.LOW, FileQuality.MEDIUM, FileQuality.HIGH].map(async (quality) => {
        const picture = { format: FileFormat.PNG, content: await soft(0).png().toBuffer() };
        const ops: FileOp[] = [{ type: FileOpType.COMPRESS, quality }];
        return (await outputOf(await convert([picture], FileFormat.GIF, ops))).length;
      }),
    );
    // A gif stores 16 or 256 colours; between medium and high only the dots that mix them differ.
    expect(sizes[0]).toBeLessThan((sizes[1] ?? 0) * 0.7);
    expect(sizes[1]).toBeLessThanOrEqual(sizes[2] ?? 0);
    const smaller = await convert([{ format: FileFormat.GIF, content }], FileFormat.GIF, [
      { type: FileOpType.COMPRESS },
    ]);
    expect((await outputOf(smaller)).length).toBeLessThan(content.length);
  });
});

describe('a watermark', () => {
  const words = 'مسودة Draft';
  /** How many pixels are no longer what they were. */
  async function changed(before: Buffer, after: Buffer, page = 0): Promise<number> {
    const [a, b] = await Promise.all(
      [before, after].map((data) => sharp(data, { page }).removeAlpha().raw().toBuffer()),
    );
    return [...(a ?? [])].filter((value, at) => Math.abs(value - (b?.[at] ?? 0)) > 8).length;
  }

  it.each(['#ffffff', '#000000', RED])(
    'can be read on %s, and the corners stay',
    async (colour) => {
      const content = await plain(colour, 300, 200).png().toBuffer();
      const result = await convert([{ format: FileFormat.PNG, content }], FileFormat.PNG, [
        { type: FileOpType.WATERMARK, text: words },
      ]);
      const data = await outputOf(result);
      expect(await sharp(data).metadata()).toMatchObject({
        width: 300,
        height: 200,
        hasAlpha: false,
      });
      expect(await changed(content, data)).toBeGreaterThan(500);
      expect(await pixelAt(data, 2, 2)).toEqual(await pixelAt(content, 2, 2));
      expect(notesOf(result)).toEqual([]);
    },
  );

  it('is on every frame of an animation', async () => {
    const content = await animation([plain(RED, 120, 80), plain(BLUE, 120, 80)]);
    const data = await outputOf(
      await convert([{ format: FileFormat.GIF, content }], FileFormat.WEBP, [
        { type: FileOpType.WATERMARK, text: words },
      ]),
    );
    expect(await sharp(data).metadata()).toMatchObject({ pages: 2 });
    expect(await changed(content, data, 0)).toBeGreaterThan(200);
    expect(await changed(content, data, 1)).toBeGreaterThan(200);
  });

  it.each([
    [' \n ', FileErrorCode.UNSUPPORTED_FORMAT],
    ['x'.repeat(101), FileErrorCode.LIMIT_EXCEEDED],
  ])('refuses words it cannot use', async (text, errorCode) => {
    const content = await plain().png().toBuffer();
    const result = await convert([{ format: FileFormat.PNG, content }], FileFormat.PNG, [
      { type: FileOpType.WATERMARK, text },
    ]);
    expect(result).toMatchObject({ ok: false, errorCode });
  });
});

describe('a pdf of a wanted size', () => {
  const photos = async (): Promise<Source[]> => [
    { format: FileFormat.JPG, content: await noise(300).jpeg({ quality: 95 }).toBuffer() },
    { format: FileFormat.PNG, content: await noise(200).png().toBuffer() },
  ];

  it('comes out under it with every page', async () => {
    const result = await convert(await photos(), FileFormat.PDF, [
      { type: FileOpType.MERGE },
      { type: FileOpType.COMPRESS, targetBytes: 60_000 },
    ]);
    const data = await outputOf(result);
    expect(data.length).toBeLessThanOrEqual(60_000);
    expect((await PDFDocument.load(data)).getPageCount()).toBe(2);
    expect(notesOf(result)).toContain(FileLossNote.QUALITY);
  });

  it('names the smallest size when it cannot', async () => {
    const result = await convert(await photos(), FileFormat.PDF, [
      { type: FileOpType.COMPRESS, targetBytes: 900 },
    ]);
    expect(result).toMatchObject({
      errorCode: FileErrorCode.TARGET_SIZE_UNREACHABLE,
      errorParams: { limit: 900 },
    });
  });
});

describe('drawings from real programs', () => {
  const run = async (before: string, body: string): Promise<FileJobResult> =>
    convert(
      [
        {
          format: FileFormat.SVG,
          content: `${before}<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40">${body}</svg>`,
        },
      ],
      FileFormat.PNG,
    );
  const rect = '<rect class="a" width="60" height="40"/>';

  it.each([
    '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">',
    '<!DOCTYPE svg>',
  ])('reads a drawing that names its standard: %s', async (doctype) => {
    const data = await outputOf(await run(`<?xml version="1.0"?>\n${doctype}\n`, rect));
    expect((await sharp(data).metadata()).width).toBe(60);
  });

  it('reads a style with a comment', async () => {
    const data = await outputOf(await run('', `<style>/* logo */ .a{fill:${RED}}</style>${rect}`));
    expect(await pixelAt(data, 5, 5)).toSatisfy(isRed);
  });

  it.each([
    ['Hindi', 'नमक', 'बतख'],
    ['Arabic', 'الله', 'اللغ'],
  ])('draws %s beside Latin letters, at the asked size', async (_name, one, other) => {
    const drawn = async (word: string): Promise<Buffer> => {
      const text = `<text x="5" y="25" font-size="12">${word} Hello</text>`;
      const ops: FileOp[] = [{ type: FileOpType.RESIZE, width: 600 }];
      const content = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40">${text}</svg>`;
      return outputOf(await convert([{ format: FileFormat.SVG, content }], FileFormat.PNG, ops));
    };
    const [first, second] = [await drawn(one), await drawn(other)];
    expect(await sharp(first).metadata()).toMatchObject({ width: 600, height: 400 });
    // Boxes for unknown letters would make both words the same picture.
    expect(first.equals(second)).toBe(false);
  });

  it.each([
    ['its own declarations', '<!DOCTYPE svg [<!ENTITY a "b">]>', rect],
    ['a second document type', '<!DOCTYPE svg><!DOCTYPE svg SYSTEM "file:///etc/passwd">', rect],
    [
      'an address between comments',
      '',
      `<style>.a{fill:/* */url(/* */http://x.test/a)}</style>${rect}`,
    ],
    ['an unfinished comment', '', `<style>.a{fill:red} /* @import</style>${rect}`],
  ])('still refuses %s', async (_name, before, body) => {
    expect(await run(before, body)).toMatchObject({ errorCode: FileErrorCode.REFUSED_UNSAFE });
  });
});
