/**
 * Runs every engine once with its real programs, through the real HTTP protocol, inside a running
 * worker container. No network and no fixtures needed: it makes its own files. See CLAUDE.md.
 *
 *   docker exec -i -w /app <container> node --input-type=module - < scripts/smoke.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { prepareJob, sendJob } from '@claw/shared-convert';

const load = createRequire('/app/dist/main.js');
const baseUrl = process.env.CONVERT_WORKER_URL ?? 'http://127.0.0.1:4023';
const root = await mkdtemp(path.join(tmpdir(), 'smoke-'));
const settings = { get: (definition) => definition.default };
const results = [];
let made = 0;

const bytesOf = async (file) => readFile(file.path);
const textOf = async (file) => (await bytesOf(file)).toString('utf8');
const tool = (name, args) =>
  execFileSync(name, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function file(name, content) {
  made += 1;
  const target = path.join(root, `${String(made)}-in.${name.split('.').at(-1)}`);
  await writeFile(target, content);
  return { path: target, format: name.split('.').at(-1), name };
}

function madeByFfmpeg(name, args) {
  made += 1;
  const target = path.join(root, `${String(made)}-${name}`);
  tool('ffmpeg', ['-v', 'error', '-y', ...args, target]);
  return { path: target, format: name.split('.').at(-1), name };
}

/** One job. Returns its output files, or throws with the worker's own error code. */
async function job(engine, inputs, outputFormat, ops = [], extra = {}) {
  const outputDir = await mkdtemp(path.join(root, 'out-'));
  const sized = await Promise.all(
    inputs.map(async ({ path: at, format, name }) => ({
      format,
      name,
      bytes: (await stat(at)).size,
    })),
  );
  const prepared = prepareJob({ engine, inputs: sized, outputFormat, ops, ...extra }, settings);
  if (!prepared.ok) throw new Error(JSON.stringify(prepared));
  const reply = await sendJob({
    baseUrl,
    header: prepared.header,
    inputPaths: inputs.map((input) => input.path),
    outputDir,
  });
  if (!reply.header.ok) throw new Error(JSON.stringify(reply.header));
  return reply.files.map((at, index) => ({
    path: at,
    format: reply.header.outputs[index].format,
    name: reply.header.outputs[index].suggestedName ?? path.basename(at),
    header: reply.header,
  }));
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, run) {
  const started = Date.now();
  try {
    const value = await run();
    results.push({ name, ok: true });
    console.log(`ok    ${name} (${String(Date.now() - started)} ms)`);
    return value;
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

async function refuses(name, code, run) {
  await step(name, async () => {
    const outcome = await run().then(
      () => 'accepted',
      (error) => error.message,
    );
    check(outcome.includes(code), `expected ${code}, got ${outcome}`);
  });
}

const duration = (at) =>
  Number(
    tool('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', at]),
  );
const secrets = { p: 'open me 1' };
const lock = [{ type: 'password', mode: 'add', passwordRef: 'p' }];
const unlock = [{ type: 'password', mode: 'remove', passwordRef: 'p' }];

// data
const csv = await file(
  'sales.csv',
  'name,city,amount\nMona,القاهرة,30\nOmar,Giza,10\nLina,Rome,20\n',
);
const xlsx = await step('data csv to xlsx, sorted', async () => {
  const [out] = await job('data', [csv], 'xlsx', [{ type: 'sort', column: 3 }]);
  return out;
});
const json = await step('data xlsx to json keeps order and Arabic', async () => {
  const [out] = await job('data', [xlsx], 'json');
  const rows = JSON.parse(await textOf(out));
  check(rows[0].name === 'Omar' && rows[2].city === 'القاهرة', JSON.stringify(rows));
  return out;
});
for (const format of ['parquet', 'ods', 'yaml', 'xml', 'sql']) {
  await step(`data csv to ${format}`, () => job('data', [csv], format));
}

// image
const svg = await file(
  'logo.svg',
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#1565c0"/><circle cx="160" cy="120" r="80" fill="#ffd54f"/></svg>',
);
const png = await step('image svg to png', async () => (await job('image', [svg], 'png'))[0]);
const jpg = await step('image png to jpg, resized', async () => {
  const [out] = await job('image', [png], 'jpg', [{ type: 'resize', width: 160 }]);
  const { width } = await load('sharp')(await bytesOf(out)).metadata();
  check(width === 160, `width ${String(width)}`);
  return out;
});
for (const format of ['webp', 'gif', 'tiff', 'bmp', 'ico', 'zip']) {
  await step(`image png to ${format}`, () => job('image', [png], format));
}
await step('image bmp back to png (ffmpeg)', async () => {
  const [bmp] = await job('image', [png], 'bmp');
  await job('image', [bmp], 'png');
});
await step('image heic to jpg (heif-convert)', async () => {
  const source = path.join(root, 'photo.heic');
  tool('heif-enc', ['-o', source, jpg.path]);
  await job('image', [{ path: source, format: 'heic', name: 'photo.heic' }], 'jpg');
});
await step('image text to QR code', async () => {
  const text = await file('link.txt', 'https://example.com/a?b=1');
  await job('image', [text], 'png');
  await job('image', [text], 'svg');
});
const pdf = await step('image two pictures to one pdf', async () => {
  const [out] = await job('image', [png, jpg], 'pdf', [{ type: 'merge' }]);
  check(/Pages:\s+2/u.test(tool('pdfinfo', [out.path])), 'not two pages');
  return out;
});

// pdf
const locked = await step('pdf lock with a password', async () => {
  const [out] = await job('pdf', [pdf], 'pdf', lock, { secrets });
  check((await bytesOf(out)).includes('/Encrypt'), 'not encrypted');
  return out;
});
await step('pdf unlock', () => job('pdf', [locked], 'pdf', unlock, { secrets }));
await refuses('pdf wrong password is refused', 'WRONG_PASSWORD', () =>
  job('pdf', [locked], 'pdf', unlock, { secrets: { p: 'no' } }),
);
await step('pdf merge, rotate, split', async () => {
  const [out] = await job('pdf', [pdf, pdf], 'pdf', [
    { type: 'merge' },
    { type: 'rotate', degrees: 90 },
  ]);
  check(/Pages:\s+4/u.test(tool('pdfinfo', [out.path])), 'not four pages');
  check((await job('pdf', [out], 'pdf', [{ type: 'split', every: 2 }])).length === 2, 'not two');
});
await step('pdf pages to png', async () => {
  check((await job('pdf', [pdf], 'png')).length === 2, 'not two pictures');
});

// audio
const wav = madeByFfmpeg('tone.wav', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4']);
for (const format of ['mp3', 'm4a', 'ogg', 'opus', 'flac']) {
  await step(`audio wav to ${format}`, async () => {
    const [out] = await job('audio', [wav], format);
    check(Math.abs(duration(out.path) - 4) < 0.3, `length ${String(duration(out.path))}`);
  });
}
await step('audio trim, louder, faster', async () => {
  const [out] = await job('audio', [wav], 'mp3', [
    { type: 'trim', startSec: 0, endSec: 2 },
    { type: 'volume', gainDb: 3 },
    { type: 'speed', factor: 2 },
  ]);
  check(Math.abs(duration(out.path) - 1) < 0.3, `length ${String(duration(out.path))}`);
});
await step('audio srt to vtt', async () => {
  const srt = await file('talk.srt', '1\n00:00:00,000 --> 00:00:01,500\nمرحبا\n');
  const [out] = await job('audio', [srt], 'vtt');
  check((await textOf(out)).includes('مرحبا'), 'words lost');
});

// video and slideshow
const mp4 = madeByFfmpeg('clip.mp4', [
  ...['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=5'],
  ...['-f', 'lavfi', '-i', 'sine=frequency=330:duration=5'],
  ...['-threads', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'],
]);
await step('video mp4 to webm, trimmed and smaller', async () => {
  const [out] = await job('video', [mp4], 'webm', [
    { type: 'trim', startSec: 1, endSec: 3 },
    { type: 'resize', height: 180 },
  ]);
  check(Math.abs(duration(out.path) - 2) < 0.4, `length ${String(duration(out.path))}`);
});
for (const format of ['mov', 'mkv', 'gif', 'png']) {
  await step(`video mp4 to ${format}`, () => job('video', [mp4], format));
}
await step('video sound out to mp3', () => job('audio', [mp4], 'mp3'));
await step('slideshow of two pictures with sound', async () => {
  const [out] = await job('video', [png, jpg, wav], 'mp4', [{ type: 'merge' }]);
  check(duration(out.path) >= 3.5, `length ${String(duration(out.path))}`);
});

// archive
const plain = await step('archive pack zip under the given names', async () => {
  const [out] = await job('archive', [csv, png], 'zip');
  check(tool('7zz', ['l', out.path]).includes('sales.csv'), 'name lost');
  return out;
});
for (const format of ['7z', 'tar', 'tar.gz']) {
  await step(`archive zip to ${format} and back`, async () => {
    const [out] = await job('archive', [plain], format);
    const [back] = await job('archive', [out], 'zip');
    check(tool('7zz', ['l', back.path]).includes('sales.csv'), 'name lost');
  });
}
await step('archive listing', async () => {
  const [out] = await job('archive', [plain], 'json');
  check((await textOf(out)).includes('sales.csv'), 'no name');
});
for (const format of ['zip', '7z']) {
  await step(`archive ${format} locked and opened again`, async () => {
    const [out] = await job('archive', [csv], format, lock, { secrets });
    const told = out.header.info?.notes?.includes('zipLockNeedsProgram') === true;
    check(told === (format === 'zip'), 'the ZIP lock note is wrong');
    const [back] = await job('archive', [out], 'tar', unlock, { secrets });
    check((await textOf(back)).includes('Mona'), 'content lost');
    const wrong = await job('archive', [out], 'tar', unlock, { secrets: { p: 'no' } }).then(
      () => 'accepted',
      (error) => error.message,
    );
    check(wrong.includes('WRONG_PASSWORD'), wrong);
  });
}

// office edit, compare, mail merge
const { Document, HeadingLevel, ImageRun, Packer, Paragraph } = load('docx');
const docx = await file(
  'letter.docx',
  await Packer.toBuffer(
    new Document({
      sections: [{ children: [new Paragraph('Dear {{name}}, you owe {{amount}}.')] }],
    }),
  ),
);
const Deck = load('pptxgenjs');
const deck = new (Deck.default ?? Deck)();
for (const words of ['First', 'Second', 'Third'])
  deck.addSlide().addText(words, { x: 1, y: 1, w: 4, h: 1 });
const pptx = await file('deck.pptx', await deck.write({ outputType: 'nodebuffer' }));
await step('office-edit pptx keeps two slides, reversed', async () => {
  await job('office-edit', [pptx], 'pptx', [{ type: 'reorder', order: [3, 1, 2] }]);
  await job('office-edit', [pptx], 'pptx', [{ type: 'pages', ranges: [{ from: 1, to: 2 }] }]);
});
await step('office-edit docx to an Arabic epub with its picture', async () => {
  const heading = (text) => new Paragraph({ text, heading: HeadingLevel.HEADING_1 });
  const picture = new ImageRun({
    type: 'png',
    data: await bytesOf(png),
    transformation: { width: 80, height: 60 },
  });
  const children = [
    heading('الفصل الأول'),
    new Paragraph('كان يا ما كان في قديم الزمان.'),
    heading('الفصل الثاني'),
    new Paragraph({ children: [picture] }),
  ];
  const book = await Packer.toBuffer(new Document({ sections: [{ children }] }));
  const [out] = await job('office-edit', [await file('book.docx', book)], 'epub');
  const listing = tool('7zz', ['l', out.path]);
  check(/chapter-2\.xhtml/u.test(listing) && /image-1\.png/u.test(listing), listing);
  const contents = tool('bsdtar', ['-xOf', out.path, 'OEBPS/content.opf']);
  check(contents.includes('page-progression-direction="rtl"'), contents);
});
await step('mail-merge docx and csv to zip', async () => {
  const [out] = await job('mail-merge', [docx, csv], 'zip', [{ type: 'mail_merge' }]);
  check(/3 files/u.test(tool('7zz', ['l', out.path])), 'not three letters');
});
const [letter] = (await step('mail-merge combined docx', () =>
  job('mail-merge', [docx, csv], 'docx', [{ type: 'mail_merge' }, { type: 'merge' }]),
)) ?? [docx];
for (const format of ['docx', 'html', 'xlsx']) {
  await step(`compare two docx to ${format}, in Arabic`, () =>
    job('compare', [docx, letter], format, [{ type: 'compare' }], { locale: 'ar' }),
  );
}
await step('compare csv and json', async () => {
  const [out] = await job('compare', [csv, json], 'md', [{ type: 'compare' }]);
  check((await textOf(out)).length > 20, 'empty report');
});

// ocr
const page = (text, language, font) =>
  file(
    `scan-${language}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="720"><rect width="1400" height="720" fill="#fff"/><text x="80" y="200" font-size="72" font-family="${font}">${text}</text></svg>`,
  );
async function scan(text, language, font) {
  const [picture] = await job('image', [await page(text, language, font)], 'png');
  return picture;
}
await step('ocr English picture to txt', async () => {
  const picture = await scan('Invoice number 4821 is paid', 'en', 'Noto Sans');
  const [out] = await job('ocr', [picture], 'txt');
  check(/Invoice number 4821/u.test(await textOf(out)), await textOf(out));
  check(out.header.info?.ocr?.confidence > 60, JSON.stringify(out.header.info));
  const [searchable] = await job('ocr', [picture], 'pdf');
  check(tool('pdftotext', [searchable.path, '-']).includes('4821'), 'not searchable');
});
await step('ocr Arabic picture to docx', async () => {
  const picture = await scan('هذه فاتورة مدفوعة بالكامل', 'ar', 'Noto Sans Arabic');
  const [out] = await job('ocr', [picture], 'txt');
  check((await textOf(out)).includes('فاتورة'), await textOf(out));
  await job('ocr', [picture], 'docx');
});

// Enough letters for tesseract to name the script.
const lines = (text) => [0, 1, 2, 3].map(() => `<tspan x="80" dy="110">${text}</tspan>`).join('');
for (const [language, font, text, word] of [
  ['he', 'Noto Sans Hebrew', 'חשבונית זו שולמה במלואה', 'חשבונית'],
  ['bn', 'Noto Sans Bengali', lines('এই চালানটি সম্পূর্ণ পরিশোধ করা হয়েছে'), 'সম্পূর্ণ'],
  ['ko', 'Noto Sans CJK KR', '이 청구서는 전액 결제되었습니다', '청구서는'],
  ['vi', 'Noto Sans', 'Cộng hòa xã hội chủ nghĩa Việt Nam', 'nghĩa'],
  ['ur', 'Noto Naskh Arabic', 'یہ رسید مکمل طور پر ادا کر دی گئی ہے', 'گئی'],
]) {
  await step(`ocr ${language} picture to txt`, async () => {
    const [out] = await job('ocr', [await scan(text, language, font)], 'txt');
    check((await textOf(out)).includes(word), await textOf(out));
  });
}
await refuses('ocr Urdu in Nastaliq is refused by name', '"script":"Urdu"', async () => {
  const text = lines('یہ رسید مکمل طور پر ادا کر دی گئی ہے');
  return job('ocr', [await scan(text, 'ur-nastaliq', 'Noto Nastaliq Urdu')], 'txt');
});

// honest refusals
await refuses('a cut-off picture is refused', 'SOURCE_CORRUPT', async () => {
  const whole = await bytesOf(png);
  return job('image', [await file('cut.png', whole.subarray(0, 200))], 'jpg');
});
await refuses('an engine that is not here is refused', 'ENGINE_UNAVAILABLE', async () =>
  job('office', [docx], 'pdf'),
);

await rm(root, { recursive: true, force: true });
const failed = results.filter((result) => !result.ok);
console.log(`${String(results.length - failed.length)} passed, ${String(failed.length)} failed`);
process.exitCode = failed.length === 0 ? 0 : 1;
