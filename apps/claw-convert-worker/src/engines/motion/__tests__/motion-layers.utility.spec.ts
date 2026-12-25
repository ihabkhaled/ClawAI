import { FileErrorCode, FileFormat } from '@claw/shared-types';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { VideoRefusal } from '../../video/utilities/video-refusal.utility';
import { checkedBox, composeStack, cornerMask, glyphPng } from '../motion-layers.utility';
import type { MotionContext, PictureSlot, StackItem } from '../motion.types';

const size = { width: 200, height: 100 };

function context(assets: MotionContext['assets'] = new Map()): MotionContext {
  return {
    job: { limits: { maxPixels: 4_000_000 } },
    settings: { maxLayersPerScene: 3 },
    assets,
    size,
  } as unknown as MotionContext;
}

const red =
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect x="100" y="50" width="50" height="50" fill="#f00"/></svg>';

function svgItem(svg: string): StackItem {
  return { kind: 'svg', layer: { svg, box: { x: 0, y: 0, width: 200, height: 100 } } };
}

async function refusal(run: () => Promise<unknown>): Promise<VideoRefusal> {
  try {
    await run();
  } catch (error: unknown) {
    if (error instanceof VideoRefusal) {
      return error;
    }
  }
  throw new Error('expected a refusal');
}

async function pixel(png: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return [...data.subarray(at, at + info.channels)];
}

describe('checkedBox', () => {
  it('rounds to whole pixels, even sizes, inside the frame', () => {
    expect(checkedBox({ x: 10.4, y: 0, width: 50.6, height: 20 }, size)).toEqual({
      x: 10,
      y: 0,
      width: 50,
      height: 20,
    });
  });

  it.each([
    { x: -1, y: 0, width: 10, height: 10 },
    { x: 150, y: 0, width: 60, height: 10 },
    { x: 0, y: 0, width: 0, height: 10 },
    { x: Number.NaN, y: 0, width: 10, height: 10 },
  ])('refuses a box outside the frame %#', (box) => {
    expect(() => checkedBox(box, size)).toThrow(VideoRefusal);
  });
});

describe('composeStack', () => {
  it('lays a full-frame drawing on a black frame of the right size', async () => {
    const png = await composeStack(context(), [svgItem(red)], 'black');
    const meta = await sharp(png).metadata();
    expect([meta.width, meta.height]).toEqual([200, 100]);
    expect((await pixel(png, 120, 70)).slice(0, 3)).toEqual([255, 0, 0]);
    expect((await pixel(png, 10, 10)).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('leaves the ground clear when asked, for the words on top', async () => {
    const png = await composeStack(context(), [svgItem(red)], 'clear');
    expect((await pixel(png, 10, 10))[3]).toBe(0);
    expect((await pixel(png, 120, 70))[3]).toBe(255);
  });

  it('puts a picture in its slot, in front of what came before', async () => {
    const photo = await sharp({
      create: { width: 20, height: 20, channels: 3, background: '#0f0' },
    })
      .png()
      .toBuffer();
    const assets = new Map([
      ['p', { assetId: 'p', index: 1, path: '', format: FileFormat.PNG, bytes: 1 }],
    ]);
    const { writeFile, mkdtemp } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = await mkdtemp(join(tmpdir(), 'motion-layer-'));
    const path = join(dir, 'p.png');
    await writeFile(path, photo);
    const slot: PictureSlot = {
      assetId: 'p',
      box: { x: 0, y: 0, width: 100, height: 100 },
      fit: 'cover',
      cornerRadius: 0,
      video: false,
      slowZoom: false,
    };
    const png = await composeStack(
      context(new Map([['p', { ...assets.get('p')!, path }]])),
      [svgItem(red), { kind: 'picture', slot }],
      'black',
    );
    expect((await pixel(png, 50, 50)).slice(0, 3)).toEqual([0, 255, 0]);
    expect((await pixel(png, 120, 70)).slice(0, 3)).toEqual([255, 0, 0]);
  });

  it.each([
    ['a script', red.replace('<rect', '<script>x</script><rect')],
    [
      'an outside link',
      red.replace('<rect', '<image href="http://evil.test/a.png" width="5" height="5"/><rect'),
    ],
    [
      'a file link',
      red.replace('<rect', '<image xlink:href="file:///etc/passwd" width="5" height="5"/><rect'),
    ],
    ['a url fill', red.replace('#f00', 'url(http://evil.test/x)')],
    ['an entity', `<!DOCTYPE svg [<!ENTITY a "b">]>${red}`],
  ])('refuses a drawing with %s', async (_, svg) => {
    const refused = await refusal(() => composeStack(context(), [svgItem(svg)], 'black'));
    expect(refused.errorCode).toBe(FileErrorCode.REFUSED_UNSAFE);
  });

  it('refuses more layers than the admin allows', async () => {
    const refused = await refusal(() =>
      composeStack(context(), [svgItem(red), svgItem(red), svgItem(red), svgItem(red)], 'black'),
    );
    expect(refused.errorParams?.limit).toBe('layers');
  });

  it('refuses a picture that was not handed in, or is not a picture', async () => {
    const slot: PictureSlot = {
      assetId: 'x',
      box: { x: 0, y: 0, width: 10, height: 10 },
      fit: 'cover',
      cornerRadius: 0,
      video: false,
      slowZoom: false,
    };
    expect(
      (await refusal(() => composeStack(context(), [{ kind: 'picture', slot }], 'black')))
        .errorCode,
    ).toBe(FileErrorCode.SOURCE_MISSING);
    const sound = new Map([
      ['x', { assetId: 'x', index: 1, path: '/x', format: FileFormat.MP3, bytes: 1 }],
    ]);
    expect(
      (await refusal(() => composeStack(context(sound), [{ kind: 'picture', slot }], 'black')))
        .errorCode,
    ).toBe(FileErrorCode.SOURCE_MISSING);
  });
});

describe('cornerMask', () => {
  it('is white inside and black in the cut corners', async () => {
    const mask = await cornerMask({ x: 0, y: 0, width: 100, height: 100 }, 30);
    expect((await pixel(mask, 50, 50))[0]).toBe(255);
    expect((await pixel(mask, 0, 0))[0]).toBe(0);
  });
});

describe('glyphPng', () => {
  const box = { x: 0, y: 0, width: 64, height: 48 };
  const sizeOf = async (glyph: string) => {
    const meta = await sharp(await glyphPng(glyph, box, 4_000_000)).metadata();
    return [meta.width, meta.height, meta.format];
  };

  it.each([
    ['one code point', '\u{1F33E}'],
    ['a flag of two', '\u{1F1EA}\u{1F1EC}'],
    ['a joined family', '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}'],
    ['a skin tone', '\u{1F9D1}\u{1F3FD}\u200D\u{1F373}'],
    ['one no font knows yet', '\u{1FAFF}'],
  ])('draws %s at the size of its box', async (_name, glyph) => {
    expect(await sizeOf(glyph)).toEqual([64, 48, 'png']);
  });

  it.each(['a', '<b>x</b>', '\u{1F33E}\u{1F525}', ''])('refuses %j', async (glyph) => {
    const refused = await refusal(() => glyphPng(glyph, box, 4_000_000));
    expect(refused.errorCode).toBe(FileErrorCode.REFUSED_UNSAFE);
  });
});
