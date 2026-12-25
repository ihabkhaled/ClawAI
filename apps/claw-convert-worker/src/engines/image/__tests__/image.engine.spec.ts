import { imageEngineSettings, settingValues } from '@claw/shared-convert';
import { readFile } from 'node:fs/promises';

import {
  type FileEngine,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  FileLossNote,
  type FileOp,
  FileOpType,
  FileResizeFit,
} from '@claw/shared-types';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

import { ToolStatus } from '../../../core/enums/tool-status.enum';
import { testJob } from '../../../core/testing/job.fixture';
import { createImageEngine } from '../image.engine';
import { decodeFailure } from '../image-failure';
import { imageEngine } from '../index';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

type Source = { format: FileFormat; content: Buffer | string };

async function jobFor(
  inputs: readonly Source[],
  outputFormat: FileFormat,
  ops: readonly FileOp[] = [],
): Promise<FileJob> {
  const made = await testJob({ engine: FileEngineId.IMAGE, inputs, outputFormat, ops });
  disposers.push(made.dispose);
  return made.job;
}

async function convert(
  inputs: readonly Source[],
  output: FileFormat,
  ops: readonly FileOp[] = [],
  engine: FileEngine = imageEngine,
): Promise<FileJobResult> {
  return engine.run(await jobFor(inputs, output, ops));
}

async function firstOutput(result: FileJobResult): Promise<Buffer> {
  if (!result.ok) {
    throw new Error(`${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  return readFile(result.outputs[0].path);
}

const codeOf = (result: FileJobResult): string => (result.ok ? 'ok' : result.errorCode);

function canvas(width = 40, height = 20, channels: 3 | 4 = 3) {
  return sharp({
    create: { width, height, channels, background: { r: 200, g: 30, b: 30, alpha: 0.5 } },
  });
}

const png = async (width?: number, height?: number): Promise<Source> => ({
  format: FileFormat.PNG,
  content: await canvas(width, height).png().toBuffer(),
});

const jpegWithGps = async (orientation = 1): Promise<Source> => ({
  format: FileFormat.JPG,
  content: await canvas()
    .jpeg()
    .withExif({
      IFD0: { Make: 'SecretPhone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 2/1 3/1' },
    })
    .withMetadata({ orientation })
    .toBuffer(),
});

async function animatedGif(): Promise<Source> {
  const frame = (colour: string): Promise<Buffer> =>
    sharp({ create: { width: 30, height: 30, channels: 3, background: colour } })
      .png()
      .toBuffer();
  const content = await sharp([await frame('#f00'), await frame('#00f')], {
    join: { animated: true },
  })
    .gif()
    .toBuffer();
  return { format: FileFormat.GIF, content };
}

const svg = (body: string, head = 'width="100" height="50"'): Source => ({
  format: FileFormat.SVG,
  content: `<svg xmlns="http://www.w3.org/2000/svg" ${head}>${body}</svg>`,
});

describe('image engine conversions', () => {
  it.each([FileFormat.JPG, FileFormat.WEBP, FileFormat.GIF, FileFormat.TIFF, FileFormat.PNG])(
    'converts a png to %s that reopens at the same size',
    async (format) => {
      const meta = await sharp(await firstOutput(await convert([await png()], format))).metadata();
      expect([meta.width, meta.height]).toEqual([40, 20]);
      expect(meta.format).toBe(format === FileFormat.JPG ? 'jpeg' : format);
    },
  );

  it('writes a bmp', async () => {
    const data = await firstOutput(await convert([await png(3, 2)], FileFormat.BMP));
    expect(data.subarray(0, 2).toString()).toBe('BM');
    expect(data.length).toBe(54 + 12 * 2);
  });

  it('says transparency was lost on the way to jpg', async () => {
    const source = { format: FileFormat.PNG, content: await canvas(8, 8, 4).png().toBuffer() };
    const result = await convert([source], FileFormat.JPG);
    expect(result.ok && result.lossNotes).toContain(FileLossNote.TRANSPARENCY);
  });

  it('resizes, crops and rotates in the order given', async () => {
    const result = await convert([await png()], FileFormat.PNG, [
      { type: FileOpType.RESIZE, width: 80 },
      { type: FileOpType.CROP, x: 0, y: 0, width: 50, height: 10 },
      { type: FileOpType.ROTATE, degrees: 90 },
    ]);
    const meta = await sharp(await firstOutput(result)).metadata();
    expect([meta.width, meta.height]).toEqual([10, 50]);
  });

  it.each([
    [FileResizeFit.CONTAIN, [10, 5]],
    [FileResizeFit.COVER, [10, 10]],
    [FileResizeFit.STRETCH, [10, 10]],
  ])('fits a box with %s', async (fit, size) => {
    const result = await convert([await png()], FileFormat.PNG, [
      { type: FileOpType.RESIZE, width: 10, height: 10, fit },
    ]);
    const meta = await sharp(await firstOutput(result)).metadata();
    expect([meta.width, meta.height]).toEqual(size);
  });

  it.each<[string, FileOp]>([
    ['huge', { type: FileOpType.RESIZE, width: 100_000 }],
    ['too much upscale', { type: FileOpType.RESIZE, width: 4000 }],
    ['zero', { type: FileOpType.RESIZE, width: 0 }],
    ['fraction', { type: FileOpType.RESIZE, width: 1.5 }],
    ['outside crop', { type: FileOpType.CROP, x: 30, y: 0, width: 20, height: 5 }],
    ['negative crop', { type: FileOpType.CROP, x: -1, y: 0, width: 5, height: 5 }],
  ])('refuses a %s request with a number', async (_name, op) => {
    const result = await convert([await png()], FileFormat.PNG, [op]);
    expect(codeOf(result)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });

  it('compresses under a byte target and refuses an impossible one', async () => {
    const noise = Buffer.from(Array.from({ length: 200 * 200 * 3 }, (_, i) => (i * 7919) % 251));
    const source = {
      format: FileFormat.PNG,
      content: await sharp(noise, { raw: { width: 200, height: 200, channels: 3 } })
        .png()
        .toBuffer(),
    };
    const fits = await convert([source], FileFormat.JPG, [
      { type: FileOpType.COMPRESS, targetBytes: 9000 },
    ]);
    expect((await firstOutput(fits)).length).toBeLessThanOrEqual(9000);
    const never = await convert([source], FileFormat.JPG, [
      { type: FileOpType.COMPRESS, targetBytes: 100 },
    ]);
    expect(codeOf(never)).toBe(FileErrorCode.TARGET_SIZE_UNREACHABLE);
  });

  describe('"make it smaller" with no number', () => {
    const noise = Buffer.from(
      Array.from({ length: 300 * 300 * 3 }, (_, i) => (i * i * 31 + i * 7919) % 251),
    );
    const jpegAt = async (quality: number): Promise<Source> => ({
      format: FileFormat.JPG,
      content: await sharp(noise, { raw: { width: 300, height: 300, channels: 3 } })
        .jpeg({ quality })
        .toBuffer(),
    });
    const smaller: FileOp = { type: FileOpType.COMPRESS };

    it('refuses a picture that is already smaller than it can make it', async () => {
      const source = await jpegAt(8);
      const result = await convert([source], FileFormat.JPG, [smaller]);
      expect(result).toMatchObject({
        errorCode: FileErrorCode.TARGET_SIZE_UNREACHABLE,
        errorParams: { limit: source.content.length },
      });
    });

    it.each([95, 72])('makes a quality %i picture smaller', async (quality) => {
      const source = await jpegAt(quality);
      const result = await convert([source], FileFormat.JPG, [smaller]);
      expect((await firstOutput(result)).length).toBeLessThan(source.content.length);
    });

    it('does not compare an enlarged picture or a drawing with its source', async () => {
      const source = await jpegAt(8);
      const enlarged = await convert([source], FileFormat.JPG, [
        { type: FileOpType.RESIZE, width: 900 },
        smaller,
      ]);
      expect(codeOf(enlarged)).toBe('ok');
      const drawing = await convert([svg('<rect width="9" height="9"/>')], FileFormat.PNG, [
        smaller,
      ]);
      expect(codeOf(drawing)).toBe('ok');
    });
  });

  it('removes location and device data by default and turns the picture upright', async () => {
    const result = await convert([await jpegWithGps(6)], FileFormat.JPG);
    const data = await firstOutput(result);
    const meta = await sharp(data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(data.includes('SecretPhone')).toBe(false);
    expect([meta.width, meta.height]).toEqual([20, 40]);
    expect(result.ok && result.lossNotes).toContain(FileLossNote.METADATA);
  });

  it('keeps metadata when asked', async () => {
    const result = await convert([await jpegWithGps()], FileFormat.JPG, [
      { type: FileOpType.METADATA, keep: true },
    ]);
    expect((await firstOutput(result)).includes('SecretPhone')).toBe(true);
  });

  it('keeps provenance while dropping the rest of the XMP', async () => {
    const xmp =
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:exif="http://ns.adobe.com/exif/1.0/" Iptc4xmpExt:DigitalSourceType="trainedAlgorithmicMedia" exif:GPSLatitude="30,2N"/></rdf:RDF></x:xmpmeta>';
    const source = {
      format: FileFormat.JPG,
      content: await canvas().jpeg().withXmp(xmp).toBuffer(),
    };
    const data = await firstOutput(await convert([source], FileFormat.PNG));
    const kept = (await sharp(data).metadata()).xmpAsString ?? '';
    expect(kept).toContain('trainedAlgorithmicMedia');
    expect(kept).not.toContain('GPSLatitude');
  });

  it('keeps an animation when resizing to webp and says so when it cannot', async () => {
    const webp = await convert([await animatedGif()], FileFormat.WEBP, [
      { type: FileOpType.RESIZE, width: 15 },
    ]);
    const meta = await sharp(await firstOutput(webp), { animated: true }).metadata();
    expect([meta.pages, meta.pageHeight]).toEqual([2, 15]);
    const still = await convert([await animatedGif()], FileFormat.PNG);
    expect(still.ok && still.lossNotes).toContain(FileLossNote.ANIMATION);
    const turned = await convert([await animatedGif()], FileFormat.GIF, [
      { type: FileOpType.ROTATE, degrees: 90 },
    ]);
    const upright = await sharp(await firstOutput(turned), { animated: true }).metadata();
    expect([upright.pages, upright.pageHeight]).toEqual([2, 30]);
  });

  it('delivers the good pictures of a batch and lists the bad one', async () => {
    const result = await convert(
      [await png(), { format: FileFormat.PNG, content: 'not a picture' }],
      FileFormat.WEBP,
    );
    expect(result.ok && result.outputs).toHaveLength(1);
    expect(result.ok && result.missed).toEqual([
      { inputIndex: 1, errorCode: FileErrorCode.SOURCE_CORRUPT },
    ]);
  });
});

describe('image engine hostile inputs', () => {
  it('refuses empty, truncated and renamed bytes', async () => {
    const good = (await png(200, 200)).content as Buffer;
    for (const content of [
      Buffer.alloc(0),
      good.subarray(0, 60),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      Buffer.from('%PDF-1.4'),
    ]) {
      const result = await convert([{ format: FileFormat.PNG, content }], FileFormat.JPG);
      expect(codeOf(result)).toBe(FileErrorCode.SOURCE_CORRUPT);
    }
  });

  it('does not call a picture damaged when the shared scratch disk is full', () => {
    const full = new Error('wbuffer_write: write failed\nsystem error: No space left on device');
    expect(decodeFailure(full).errorCode).toBe(FileErrorCode.BUSY);
    expect(decodeFailure(new Error('bad header')).errorCode).toBe(FileErrorCode.SOURCE_CORRUPT);
  });

  it('refuses a picture over the pixel limit before decoding it', async () => {
    const job = await jobFor([await png(200, 200)], FileFormat.JPG);
    const result = await imageEngine.run({ ...job, limits: { ...job.limits, maxPixels: 1000 } });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'pixels', got: 40_000 },
    });
  });

  it('refuses a huge bmp from its header', async () => {
    const bomb = Buffer.alloc(60);
    bomb.write('BM');
    bomb.writeUInt32LE(40, 14);
    bomb.writeInt32LE(60_000, 18);
    bomb.writeInt32LE(60_000, 22);
    const result = await convert([{ format: FileFormat.BMP, content: bomb }], FileFormat.PNG);
    expect(codeOf(result)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });

  it('refuses a huge heic from its size box before any program runs', async () => {
    const bomb = Buffer.alloc(48);
    bomb.write('\u0000\u0000\u0000\u0018ftypheic', 0, 'binary');
    bomb.write('ispe', 28);
    bomb.writeUInt32BE(60_000, 36);
    bomb.writeUInt32BE(60_000, 40);
    const result = await convert([{ format: FileFormat.HEIC, content: bomb }], FileFormat.JPG);
    expect(codeOf(result)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });

  it('respects abort, switches, unsupported formats and ops', async () => {
    const job = await jobFor([await png()], FileFormat.JPG);
    expect(codeOf(await imageEngine.run({ ...job, signal: AbortSignal.abort() }))).toBe(
      FileErrorCode.TIMEOUT,
    );
    const off = createImageEngine({ ...settingValues(imageEngineSettings), enabled: false });
    expect(codeOf(await convert([await png()], FileFormat.JPG, [], off))).toBe(
      FileErrorCode.ENGINE_UNAVAILABLE,
    );
    for (const output of [FileFormat.HEIC, FileFormat.SVG, FileFormat.MP3]) {
      expect(codeOf(await convert([await png()], output))).toBe(FileErrorCode.UNSUPPORTED_FORMAT);
    }
    expect(codeOf(await convert([await png()], FileFormat.PNG, [{ type: FileOpType.MUTE }]))).toBe(
      FileErrorCode.UNSUPPORTED_FORMAT,
    );
  });

  it('calls heif-convert with an argument array and reports a missing program', async () => {
    const calls: (readonly string[])[] = [];
    const engine = createImageEngine(settingValues(imageEngineSettings), (tool, args) => {
      calls.push([tool, ...args]);
      return Promise.resolve({
        status: ToolStatus.SPAWN_FAILED,
        exitCode: null,
        stdout: Buffer.alloc(0),
        stderr: '',
      });
    });
    const heic = Buffer.from('000000186674797068656963000000006d69663168656963', 'hex');
    const source = { format: FileFormat.HEIC, content: heic };
    const result = await convert([source], FileFormat.JPG, [], engine);
    expect(codeOf(result)).toBe(FileErrorCode.ENGINE_UNAVAILABLE);
    expect(calls[0]?.[0]).toBe('heif-convert');
    expect(calls[0]).toHaveLength(3);
  });
});

describe('image to pdf, icons and qr', () => {
  it('puts every picture on its own page, in the asked order', async () => {
    const result = await convert([await png(40, 20), await png(20, 60)], FileFormat.PDF, [
      { type: FileOpType.MERGE, order: [2, 1] },
    ]);
    const pdf = await PDFDocument.load(await firstOutput(result));
    expect(pdf.getPages().map((page) => page.getSize())).toEqual([
      { width: 15, height: 45 },
      { width: 30, height: 15 },
    ]);
  });

  it('keeps every page of a tiff', async () => {
    const page = await canvas(10, 10).png().toBuffer();
    const content = await sharp([page, page, page], { join: { animated: true } })
      .tiff()
      .toBuffer();
    const result = await convert([{ format: FileFormat.TIFF, content }], FileFormat.PDF);
    expect((await PDFDocument.load(await firstOutput(result))).getPageCount()).toBe(3);
  });

  describe('a tiff scan with one portrait and one landscape page', () => {
    // One strip, eight bit grey, little endian: every page has its own size.
    const mixedTiff = (sizes: readonly (readonly [number, number])[]): Buffer => {
      const parts: Buffer[] = [Buffer.from('49492a0008000000', 'hex')];
      let offset = 8;
      for (const [index, [width, height]] of sizes.entries()) {
        const tags = [
          [256, width],
          [257, height],
          [258, 8],
          [259, 1],
          [262, 1],
          [273, offset + 2 + 9 * 12 + 4],
          [277, 1],
          [278, height],
          [279, width * height],
        ] as const;
        const directory = Buffer.alloc(2 + tags.length * 12 + 4);
        directory.writeUInt16LE(tags.length, 0);
        for (const [position, [tag, value]] of tags.entries()) {
          directory.writeUInt16LE(tag, 2 + position * 12);
          directory.writeUInt16LE(4, 4 + position * 12);
          directory.writeUInt32LE(1, 6 + position * 12);
          directory.writeUInt32LE(value, 10 + position * 12);
        }
        const pixels = Buffer.alloc(width * height, 90 + index * 60);
        offset += directory.length + pixels.length;
        directory.writeUInt32LE(index === sizes.length - 1 ? 0 : offset, directory.length - 4);
        parts.push(directory, pixels);
      }
      return Buffer.concat(parts);
    };
    const scan = {
      format: FileFormat.TIFF,
      content: mixedTiff([
        [100, 140],
        [140, 100],
      ]),
    };

    it('becomes a pdf with both pages in their own shape', async () => {
      const pdf = await PDFDocument.load(await firstOutput(await convert([scan], FileFormat.PDF)));
      expect(pdf.getPages().map((page) => page.getSize())).toEqual([
        { width: 75, height: 105 },
        { width: 105, height: 75 },
      ]);
    });

    it('becomes a png of the first page and says pages were left out', async () => {
      const result = await convert([scan], FileFormat.PNG);
      const meta = await sharp(await firstOutput(result)).metadata();
      expect([meta.width, meta.height]).toEqual([100, 140]);
      expect(result.ok && result.lossNotes).toContain(FileLossNote.ANIMATION);
    });

    it('is not called damaged when it cannot be an animation', async () => {
      expect(codeOf(await convert([scan], FileFormat.WEBP))).toBe(FileErrorCode.UNSUPPORTED_FORMAT);
    });

    it('is still refused when a later page is cut off or too large', async () => {
      const cut = scan.content.subarray(0, scan.content.length - 9000);
      expect(
        codeOf(await convert([{ format: FileFormat.TIFF, content: cut }], FileFormat.PDF)),
      ).toBe(FileErrorCode.SOURCE_CORRUPT);
      const job = await jobFor(
        [
          {
            format: FileFormat.TIFF,
            content: mixedTiff([
              [10, 10],
              [140, 100],
            ]),
          },
        ],
        FileFormat.PDF,
      );
      const limited = { ...job, limits: { ...job.limits, maxPixels: 1000 } };
      expect(await imageEngine.run(limited)).toMatchObject({
        errorParams: { limit: 'pixels', got: 14_000 },
      });
    });
  });

  it.each([
    ['too short', [2, 1]],
    ['with a picture that is not there', [1, 2, 9]],
    ['with a picture twice', [1, 2, 2]],
  ])('refuses a page order %s instead of losing a picture', async (_name, order) => {
    const inputs = [await png(4, 4), await png(5, 5), await png(6, 6)];
    const result = await convert(inputs, FileFormat.PDF, [{ type: FileOpType.MERGE, order }]);
    expect(codeOf(result)).toBe(FileErrorCode.SOURCE_MISSING);
  });

  it('builds a real ico and a favicon bundle without stretching', async () => {
    const ico = await firstOutput(await convert([await png(300, 100)], FileFormat.ICO));
    expect([ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([1, 3]);
    const bundle = await convert([svg('<circle cx="50" cy="25" r="20"/>')], FileFormat.ZIP);
    const zip = await JSZip.loadAsync(await firstOutput(bundle));
    expect(Object.keys(zip.files).sort()).toEqual([
      'apple-touch-icon.png',
      'favicon.html',
      'favicon.ico',
      'favicon.svg',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'site.webmanifest',
    ]);
  });

  const text = (content: string | Buffer): Source => ({ format: FileFormat.TXT, content });

  it.each([
    'https://example.com/menu?id=7&lang=zh',
    'WIFI:T:WPA;S:sakura-home;P:example-pass;;',
    'مرحبا بكم',
    'मेरा नाम',
    'a',
  ])('makes a square QR that passes the module read-back: %s', async (payload) => {
    const data = await firstOutput(await convert([text(payload)], FileFormat.PNG));
    const meta = await sharp(data).metadata();
    expect(meta.width).toBe(meta.height);
    const vector = await firstOutput(await convert([text(payload)], FileFormat.SVG));
    expect(vector.toString()).toContain('<path');
  });

  it('refuses an empty, oversized, binary or script QR', async () => {
    const cases: [string | Buffer, FileErrorCode][] = [
      ['', FileErrorCode.SOURCE_MISSING],
      ['x'.repeat(5000), FileErrorCode.LIMIT_EXCEEDED],
      [Buffer.from([0xff, 0xfe, 0x00]), FileErrorCode.SOURCE_CORRUPT],
      ['javascript:alert(1)', FileErrorCode.REFUSED_UNSAFE],
    ];
    for (const [content, code] of cases) {
      expect(codeOf(await convert([text(content)], FileFormat.PNG))).toBe(code);
    }
  });
});

describe('svg', () => {
  it('renders to the asked width, non-latin text included', async () => {
    const result = await convert(
      [svg('<rect width="100" height="50"/><text y="20">سلام</text>')],
      FileFormat.PNG,
      [{ type: FileOpType.RESIZE, width: 1024 }],
    );
    const meta = await sharp(await firstOutput(result)).metadata();
    expect([meta.width, meta.height]).toEqual([1024, 512]);
  });

  it('returns a cleaned svg', async () => {
    const result = await convert(
      [svg('<defs><rect id="a" width="5" height="5"/></defs><use href="#a" fill="red"/>')],
      FileFormat.SVG,
    );
    expect((await firstOutput(result)).toString()).toContain('<use');
  });

  const INKSCAPE =
    'xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="9" height="9"';

  it.each([
    ['a Windows export path', '<g inkscape:export-filename="C:\\Users\\me\\logo.png"/>'],
    ['an id with an at sign', '<g id="icon@2x"/>'],
    ['a vertical font name', '<text y="5" font-family="@MS Gothic">a</text>'],
    ['a handler in editor data', '<g inkscape:onload="x"/>'],
  ])('accepts %s', async (_name, body) => {
    const source = svg(`<rect width="9" height="9"/>${body}`, INKSCAPE);
    expect(codeOf(await convert([source], FileFormat.PNG))).toBe('ok');
  });

  it('takes editor data out of the clean copy and says so', async () => {
    const path = '/home/alice/secret-client/logo.png';
    const source = svg(
      `<rect width="9" height="9" inkscape:export-filename="${path}" id="icon@2x"/>` +
        `<use xmlns:x="http://www.w3.org/1999/xlink" x:href="#icon@2x"/>`,
      `${INKSCAPE} inkscape:label="${path}"`,
    );
    const result = await convert([source], FileFormat.SVG);
    const clean = (await firstOutput(result)).toString();
    expect(clean).not.toContain('alice');
    expect(clean).not.toContain('inkscape');
    expect(clean).toContain('href="#icon@2x"');
    expect(result.ok && result.lossNotes).toContain(FileLossNote.METADATA);
    const plain = await convert([svg('<rect width="9" height="9"/>')], FileFormat.SVG);
    expect(plain.ok && plain.lossNotes).toEqual([]);
  });

  it.each([
    ['xlink:href', 'xmlns:xlink="http://www.w3.org/1999/xlink"'],
    ['x:href', 'xmlns:x="http://www.w3.org/1999/xlink"'],
  ])('counts copies made through %s', async (name, declaration) => {
    const level = (i: number): string =>
      `<g id="l${String(i)}">${`<use ${name}="#l${String(i - 1)}"/>`.repeat(10)}</g>`;
    const bomb = `<rect id="l0"/>${Array.from({ length: 5 }, (_, i) => level(i + 1)).join('')}`;
    const result = await convert(
      [svg(bomb, `width="5" height="5" ${declaration}`)],
      FileFormat.PNG,
    );
    expect(codeOf(result)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });

  it.each([
    ['local file', '<image href="file:///etc/passwd"/>'],
    ['remote image', '<image href="http://169.254.169.254/"/>'],
    ['relative image', '<image href="../secret.png" width="5" height="5"/>'],
    ['nested svg data', '<image href="data:image/svg+xml;base64,PHN2Zy8+"/>'],
    ['svg posing as png', '<image href="data:image/png;base64,PHN2Zy8+"/>'],
    ['svg posing as gif', '<image href="data:image/gif;base64,R0lGPHN2Zy8+"/>'],
    ['script', '<script>alert(1)</script>'],
    ['handler', '<rect onload="alert(1)" width="1" height="1"/>'],
    ['foreignObject', '<foreignObject/>'],
    ['css url', '<rect style="fill:url(http://x.test/a)"/>'],
    ['css import', '<style>@import "http://x.test/a.css";</style>'],
    ['css escape', '<style>rect{fill:u\\72l(http://x.test)}</style>'],
    ['external use', '<use href="other.svg#a"/>'],
    ['escaped paint', '<rect fill="u\\72l(http://x.test/a)" width="1" height="1"/>'],
    ['paint from outside', '<rect stroke="url(http://x.test/a)" width="1" height="1"/>'],
    ['url in any attribute', '<rect made-up="url(http://x.test/a)" width="1" height="1"/>'],
    ['another base', '<g xml:base="http://x.test/"/>'],
  ])('refuses %s', async (_name, body) => {
    expect(codeOf(await convert([svg(body)], FileFormat.PNG))).toBe(FileErrorCode.REFUSED_UNSAFE);
  });

  const run = async (source: Source): Promise<string> =>
    codeOf(await convert([source], FileFormat.PNG));

  it('refuses an element with very many attributes before the slow reading of it', async () => {
    const many = (count: number): string =>
      `<rect width="9" height="9" ${Array.from({ length: count }, (_, at) => `a${String(at)}="1"`).join(' ')}/>`;
    const started = cpuMs();
    expect(await run(svg(many(80_000)))).toBe(FileErrorCode.LIMIT_EXCEEDED);
    expect(await run(svg(`<rect ${'a '.repeat(200_000)}/>`))).toBe(FileErrorCode.SOURCE_CORRUPT);
    expect(cpuMs() - started).toBeLessThan(2000);
    const ordinary = await convert([svg(many(60).repeat(20))], FileFormat.PNG);
    expect(ordinary.ok).toBe(true);
  });

  it('refuses entities, broken markup, use bombs, giants and blank drawings', async () => {
    const entity =
      '<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>';
    expect(await run({ format: FileFormat.SVG, content: entity })).toBe(
      FileErrorCode.REFUSED_UNSAFE,
    );
    const broken = '<svg xmlns="http://www.w3.org/2000/svg"><g>';
    expect(await run({ format: FileFormat.SVG, content: broken })).toBe(
      FileErrorCode.SOURCE_CORRUPT,
    );
    const level = (i: number): string =>
      `<g id="l${String(i)}">${`<use href="#l${String(i - 1)}"/>`.repeat(10)}</g>`;
    const bomb = `<rect id="l0"/>${Array.from({ length: 9 }, (_, i) => level(i + 1)).join('')}`;
    expect(await run(svg(bomb))).toBe(FileErrorCode.LIMIT_EXCEEDED);
    expect(await run(svg('<g id="a"><use href="#a"/></g>'))).toBe(FileErrorCode.LIMIT_EXCEEDED);
    expect(await run(svg(''))).toBe(FileErrorCode.VERIFY_FAILED);
    const giant = svg('<rect width="9" height="9"/>', 'width="100000" height="100000"');
    expect(await run(giant)).toBe(FileErrorCode.LIMIT_EXCEEDED);
  });
});
