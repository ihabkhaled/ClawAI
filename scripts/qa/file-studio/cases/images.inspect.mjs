/** The second look at every picture, with programs the image engine never uses. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

export const packages = [
  'imagemagick',
  'libimage-exiftool-perl',
  'zbar-tools',
  'poppler-utils',
  'icoutils',
  'unzip',
  'webp',
  'librsvg2-common',
  'librsvg2-bin',
];

const text = (done) => done.stdout.toString('utf8');

/** One frame as RGBA: { width, height, at(x, y) }. -coalesce makes whole frames of partial ones. */
function pixelsOf(tool, target, frame = 0) {
  const size = text(tool('identify', ['-format', '%w %h\n', `${target}[0]`]));
  const [width, height] = size.trim().split(' ').map(Number);
  const pick = ['-coalesce', '(', '-clone', String(frame), ')', '-delete', '0--2'];
  const raw = tool('convert', [target, ...pick, '-colorspace', 'sRGB', '-depth', '8', 'rgba:-']);
  const at = (x, y) => [...raw.stdout.subarray((y * width + x) * 4, (y * width + x + 1) * 4)];
  return { width, height, at };
}

function near(got, wanted, tolerance, where) {
  const off = Math.max(...wanted.map((value, index) => Math.abs(value - got[index])));
  assert.ok(off <= tolerance, `${where}: colour ${got.join(',')}, wanted ${wanted.join(',')}`);
}

function checkPixels(picture, output) {
  const { pixels = [], tolerance = 24, transparentAt, sharpEdgeAt, ink, marked } = output;
  for (const [x, y, colour] of pixels)
    near(picture.at(x, y), colour, tolerance, `${String(x)},${String(y)}`);
  if (transparentAt) assert.equal(picture.at(...transparentAt)[3], 0, 'transparency lost');
  if (sharpEdgeAt) {
    // The red rectangle ends here: an enlarged picture would have a wide soft edge.
    const [x, y] = sharpEdgeAt;
    assert.ok(picture.at(x - 3, y)[3] === 255 && picture.at(x + 3, y)[3] === 0, 'the edge is soft');
  }
  if (marked) {
    let other = 0;
    for (let y = 0; y < picture.height; y += 3)
      for (let x = 0; x < picture.width; x += 3)
        if (Math.abs(picture.at(x, y)[0] - marked[0]) > 20) other += 1;
    assert.ok(other > 200, `only ${String(other)} dots of a watermark`);
  }
  if (ink) {
    let dark = 0;
    for (let y = 0; y < picture.height; y += 3)
      for (let x = 0; x < picture.width; x += 3) if (picture.at(x, y)[3] > 128) dark += 1;
    assert.ok(dark > ink, `only ${String(dark)} dots of text`);
  }
}

function checkMotion(target, output, tool) {
  const rows = text(tool('identify', ['-format', '%T %w %h\n', target]))
    .trim()
    .split('\n');
  if (output.frames) assert.equal(rows.length, output.frames, 'frames');
  if (output.delays) {
    // ImageMagick counts in hundredths of a second.
    const delays = rows.map((row) => Number(row.split(' ')[0]) * 10);
    assert.deepEqual(delays, output.delays, 'frame times');
  }
  if (output.frameColours) {
    const [x, y, colours] = output.frameColours;
    for (const [frame, colour] of colours.entries())
      near(pixelsOf(tool, target, frame).at(x, y), colour, 24, `frame ${String(frame + 1)}`);
  }
}

function checkPdf(target, output, tool) {
  const info = text(tool('pdfinfo', ['-l', '-1', target]));
  const sizes = [...info.matchAll(/^Page\s+(?:\d+ )?size:\s+([\d.]+) x ([\d.]+)/gmu)].map(
    (match) => [Number(match[1]), Number(match[2])],
  );
  if (output.pages) assert.deepEqual(sizes, output.pages, 'page sizes');
  if (output.pixels) {
    // 96 dots an inch is one dot for each pixel of the picture.
    const picture = tool('pdftoppm', ['-r', '96', '-png', '-singlefile', target]).stdout;
    checkPixels(fromPng(picture, tool), output);
  }
}

function fromPng(data, tool) {
  const stem = `/tmp/${String(Math.random()).slice(2)}.png`;
  writeFileSync(stem, data);
  return pixelsOf(tool, stem);
}

function checkTags(target, output, tool) {
  const tags = JSON.parse(
    text(tool('exiftool', ['-j', '-n', '-api', 'LargeFileSupport=1', target])),
  )[0];
  for (const [tag, value] of Object.entries(output.tags ?? {}))
    assert.ok(String(tags[tag]).includes(value), `${tag} is ${String(tags[tag])}`);
  if (output.without) {
    const all = `${JSON.stringify(tags)} ${readFileSync(target).toString('latin1')}`;
    for (const word of output.without) assert.ok(!all.includes(word), `${word} is still there`);
  }
}

const KINDS = { jpg: 'JPEG', png: 'PNG', webp: 'WEBP', gif: 'GIF', tiff: 'TIFF', bmp: 'BMP3' };

export async function run(output, target, tool) {
  checkTags(target, output, tool);
  if (output.atMost) assert.ok(output.bytes <= output.atMost, `${String(output.bytes)} bytes`);
  if (output.format === 'pdf') return checkPdf(target, output, tool);
  if (output.format === 'svg') return void tool('rsvg-convert', [target]);
  if (output.format === 'zip') {
    const listing = text(tool('unzip', ['-t', target]));
    for (const entry of output.entries) assert.ok(listing.includes(entry), `${entry} is missing`);
    return;
  }
  if (output.format === 'ico') {
    const listing = text(tool('icotool', ['-l', target]));
    const sizes = [...listing.matchAll(/--width=(\d+)/gu)].map((match) => Number(match[1]));
    assert.deepEqual(sizes, output.icons);
    return;
  }
  const kind = text(tool('identify', ['-format', '%m\n', `${target}[0]`])).trim();
  assert.equal(kind, KINDS[output.format]);
  if (output.large) {
    // More pixels than ImageMagick may hold here.
    assert.equal(text(tool('identify', ['-format', '%wx%h', target])), output.large);
    return;
  }
  const picture = pixelsOf(tool, target);
  if (output.width)
    assert.deepEqual([picture.width, picture.height], [output.width, output.height]);
  checkPixels(picture, output);
  checkMotion(target, output, tool);
  if (output.qr) {
    const read = text(tool('zbarimg', ['-q', '--raw', '--oneshot', '-Sbinary', target]));
    assert.equal(read.trimEnd(), output.qr);
  }
}
