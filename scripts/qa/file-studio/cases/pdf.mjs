/** PDF and text recognition jobs. Every source file is made here; pdf.inspect.mjs takes the second look. */
import { copyFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const FIXTURES = '/qa/fixtures/pdf';
const LATIN = 'DejaVu Sans, Noto Sans';
const ARABIC = 'Noto Naskh Arabic, Noto Sans Arabic';
const secrets = { p: 'كلمة سر 1 & "x"' };
const lock = { type: 'password', mode: 'add', passwordRef: 'p' };
const unlock = { type: 'password', mode: 'remove', passwordRef: 'p' };
const mailMerge = [{ type: 'mail_merge' }];
const range = (from, to = from) => ({ from, to });
const escapeXml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const unmarked = (text) => text.normalize('NFKC').replaceAll(/[\u200E\u200F\u202A-\u202E]/gu, '');
const asCells = (rows) =>
  rows.map((row) => row.map((cell) => (/^[\d.]+$/u.test(cell) ? Number(cell) : cell)));

const drawing = (width, height, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/>${body}</svg>`;

/** A ruled table, as a picture. */
function table({ rows, columns, font = LATIN, rightToLeft = false, ruled = true }) {
  const [size, rowHeight] = [40, 90];
  const width = columns.reduce((sum, column) => sum + column, 0) + 80;
  const height = rows.length * rowHeight + 80;
  const parts = [];
  const rule = (path) => ruled && parts.push(`<path d="${path}" stroke="#000" stroke-width="3"/>`);
  for (let row = 0; row <= rows.length; row += 1) rule(`M40 ${40 + row * rowHeight}H${width - 40}`);
  let x = 40;
  for (const [index, column] of [...columns, 0].entries()) {
    rule(`M${x} 40V${height - 40}`);
    for (const [row, cells] of rows.entries()) {
      const cell = rightToLeft ? cells[columns.length - 1 - index] : cells[index];
      if (index === columns.length || !cell) continue;
      const at = rightToLeft ? x + column - 20 : x + 20;
      const direction = rightToLeft ? 'direction="rtl"' : '';
      parts.push(
        `<text x="${at}" y="${40 + (row + 0.65) * rowHeight}" font-size="${size}" font-family="${font}" ${direction}>${escapeXml(cell)}</text>`,
      );
    }
    x += column;
  }
  return drawing(width, height, parts.join(''));
}

/** A page of large print, as a picture. */
function print(texts, { font = LATIN, rightToLeft = false } = {}) {
  const [width, height, size] = [1654, 2339, 44];
  const x = rightToLeft ? width - 150 : 150;
  const direction = rightToLeft ? 'direction="rtl"' : '';
  const body = texts.map(
    (text, index) =>
      `<text x="${x}" y="${200 + index * size * 2}" font-size="${size}" font-family="${font}" ${direction}>${escapeXml(text)}</text>`,
  );
  return drawing(width, height, body.join(''));
}

export async function run(kit) {
  const { load, check, tool, toolText, place, file, job, send, expects, step, refuses } = kit;
  const { PDFDocument, PDFName, PDFString, StandardFonts, degrees, rgb } = load('pdf-lib');
  const sharp = load('sharp');

  const png = (svg) => sharp(Buffer.from(svg)).png().toBuffer();
  const textOf = (at) => toolText('pdftotext', [at, '-']);
  const pagesOf = (at) => Number(/Pages:\s+(\d+)/u.exec(toolText('pdfinfo', [at]))[1]);
  const turnsOf = (at) =>
    [...toolText('pdfinfo', ['-l', '9', at]).matchAll(/rot:\s+(\d+)/gu)].map((match) => match[1]);
  const wordsOf = (at) =>
    textOf(at)
      .split('\f')
      .map((page) => page.trim().split('\n')[0])
      .filter(Boolean);
  const again = (reply) => ({ path: reply.files[0].path, format: 'pdf', name: 'again.pdf' });
  function same(got, want) {
    const [left, right] = [JSON.stringify(got), JSON.stringify(want)];
    check(left === right, `got ${left}, want ${right}`);
  }

  async function pdf(name, texts, { size = [595, 842], change, save } = {}) {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    for (const text of texts) {
      const page = document.addPage(size);
      if (text) page.drawText(text, { x: 60, y: size[1] - 90, size: 24, font });
    }
    await change?.(document, font);
    return file(name, await document.save(save));
  }
  async function picturesPdf(name, pictures) {
    const document = await PDFDocument.create();
    for (const picture of pictures) {
      const isJpg = picture[0] === 0xff;
      const image = await (isJpg ? document.embedJpg(picture) : document.embedPng(picture));
      document.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
    }
    return file(name, await document.save());
  }
  /** Real shaped text in any script, drawn beforehand with embedded fonts (../fixtures/pdf/make.sh). */
  function drawnPdf(name) {
    const source = place(name);
    copyFileSync(`${FIXTURES}/${name}`, source.path);
    return source;
  }

  const five = await pdf('report.pdf', ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']);
  const contract = await pdf('contract.pdf', ['CONTRACT 1', 'CONTRACT 2']);
  const annex = await pdf('annex.pdf', ['ANNEX'], { size: [842, 595] });
  const invoice = await pdf('invoice.pdf', ['INVOICE']);
  const sixty = await pdf(
    'many.pdf',
    Array.from({ length: 60 }, (_, index) => `P${String(index + 1)}`),
  );

  // Joining and page work
  await step('merge three files in the order named', async () => {
    const ops = [{ type: 'merge', order: [3, 1, 2] }];
    const reply = await job('pdf', [annex, invoice, contract], 'pdf', ops);
    same(wordsOf(reply.files[0].path), ['CONTRACT 1', 'CONTRACT 2', 'ANNEX', 'INVOICE']);
    expects({
      pages: 4,
      words: ['CONTRACT 1', 'ANNEX', 'INVOICE'],
      sizes: ['595x842', '595x842', '842x595', '595x842'],
    });
  });
  await step('merge without an order keeps the given one', async () => {
    const reply = await job('pdf', [invoice, contract], 'pdf', [{ type: 'merge' }]);
    same(wordsOf(reply.files[0].path), ['INVOICE', 'CONTRACT 1', 'CONTRACT 2']);
    expects({ pages: 3 });
  });
  await refuses(
    'merge with a file missing from the order',
    'CONVERSION_FAILED',
    () => send('pdf', [invoice, contract], 'pdf', [{ type: 'merge', order: [1, 1] }]),
    { reason: 'order_incomplete' },
  );
  await refuses(
    'two files without a merge',
    'CONVERSION_FAILED',
    () => send('pdf', [invoice, contract], 'pdf', [{ type: 'rotate', degrees: 90 }]),
    { reason: 'one_file_only' },
  );
  await step('keep pages 2 to 4', async () => {
    const reply = await job('pdf', [five], 'pdf', [{ type: 'pages', ranges: [range(2, 4)] }]);
    same(wordsOf(reply.files[0].path), ['TWO', 'THREE', 'FOUR']);
    expects({ pages: 3, words: ['TWO', 'FOUR'], without: ['ONE', 'FIVE'] });
  });
  await step('keep pages 5, 1 and 2 in that order', async () => {
    const ops = [{ type: 'pages', ranges: [range(5), range(1, 2)] }];
    same(wordsOf((await job('pdf', [five], 'pdf', ops)).files[0].path), ['FIVE', 'ONE', 'TWO']);
  });
  await step('delete page 3', async () => {
    const ops = [{ type: 'pages', ranges: [range(3)], drop: true }];
    const reply = await job('pdf', [five], 'pdf', ops);
    same(wordsOf(reply.files[0].path), ['ONE', 'TWO', 'FOUR', 'FIVE']);
    expects({ pages: 4, without: ['THREE'] });
  });
  await refuses(
    'delete every page',
    'CONVERSION_FAILED',
    () => send('pdf', [five], 'pdf', [{ type: 'pages', ranges: [range(1, 5)], drop: true }]),
    { reason: 'no_pages_left' },
  );
  await refuses(
    'a page that is not there',
    'CONVERSION_FAILED',
    () => send('pdf', [five], 'pdf', [{ type: 'rotate', degrees: 90, ranges: [range(40)] }]),
    { reason: 'page_out_of_range', limit: 5, got: 40 },
  );
  await step('reorder backwards', async () => {
    const reply = await job('pdf', [five], 'pdf', [{ type: 'reorder', order: [5, 4, 3, 2, 1] }]);
    same(wordsOf(reply.files[0].path), ['FIVE', 'FOUR', 'THREE', 'TWO', 'ONE']);
  });
  await refuses(
    'reorder that forgets a page',
    'CONVERSION_FAILED',
    () => send('pdf', [five], 'pdf', [{ type: 'reorder', order: [1, 2, 3] }]),
    { reason: 'order_incomplete', limit: 5, got: 3 },
  );
  await step('rotate every page a quarter to the right', async () => {
    const reply = await job('pdf', [contract], 'pdf', [{ type: 'rotate', degrees: 90 }]);
    same(turnsOf(reply.files[0].path), ['90', '90']);
    expects({ pages: 2, words: ['CONTRACT 1'], drawn: '842x595' });
  });
  await step('rotate only page 2, already turned once', async () => {
    const turned = await pdf('turned.pdf', ['A', 'B', 'C'], {
      change: (document) => document.getPage(1).setRotation(degrees(90)),
    });
    const ops = [{ type: 'rotate', degrees: 90, ranges: [range(2)] }];
    same(turnsOf((await job('pdf', [turned], 'pdf', ops)).files[0].path), ['0', '180', '0']);
  });
  await step('split into single pages', async () => {
    const reply = await job('pdf', [five], 'pdf', [{ type: 'split', every: 1 }]);
    const words = reply.files.map((item) => wordsOf(item.path)[0]);
    same(words, ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']);
    same(new Set(reply.files.map((item) => item.name)).size, 5);
  });
  await step('split every two pages, the last part shorter', async () => {
    const reply = await job('pdf', [five], 'pdf', [{ type: 'split', every: 2 }]);
    same(
      reply.files.map((item) => pagesOf(item.path)),
      [2, 2, 1],
    );
  });
  await refuses(
    'split one page',
    'CONVERSION_FAILED',
    () => send('pdf', [invoice], 'pdf', [{ type: 'split', every: 1 }]),
    { reason: 'nothing_to_split' },
  );
  await refuses(
    'split into more files than allowed',
    'LIMIT_EXCEEDED',
    () => send('pdf', [sixty], 'pdf', [{ type: 'split', every: 1 }]),
    { limit: 20, got: 60 },
  );
  await step('merge, choose, rotate and lock in one job', async () => {
    const ops = [
      { type: 'merge' },
      { type: 'pages', ranges: [range(2, 3)] },
      { type: 'rotate', degrees: 180 },
      lock,
    ];
    const reply = await job('pdf', [five, invoice], 'pdf', ops, { secrets });
    expects({ pages: 2, password: secrets.p, words: ['TWO', 'THREE'] });
    const open = await job('pdf', [again(reply)], 'pdf', [unlock], { secrets });
    same(turnsOf(open.files[0].path), ['180', '180']);
  });
  await step('two forms with the same field names both keep their values', async () => {
    const form = (value) =>
      pdf('form.pdf', ['FORM'], {
        change: (document) => {
          const field = document.getForm().createTextField('name');
          field.setText(value);
          field.addToPage(document.getPage(0), { x: 60, y: 600, width: 300, height: 30 });
        },
      });
    const forms = [await form('Mona'), await form('Omar')];
    const reply = await job('pdf', forms, 'pdf', [{ type: 'merge' }]);
    const text = textOf(reply.files[0].path);
    check(text.includes('Mona') && text.includes('Omar'), text);
    expects({ pages: 2, words: ['Mona', 'Omar'] });
  });

  // Size
  await step('compress a wasteful file without loss', async () => {
    const wasteful = place('wasteful.pdf');
    const loose = ['--stream-data=uncompress', '--object-streams=disable'];
    tool('qpdf', [...loose, sixty.path, wasteful.path]);
    const reply = await job('pdf', [wasteful], 'pdf', [{ type: 'compress', quality: 'high' }]);
    const before = (await readFile(wasteful.path)).length;
    check(reply.files[0].bytes < before * 0.7, 'hardly smaller');
    check(!reply.lossNotes?.includes('quality'), 'claims a loss');
    expects({ pages: 60, words: ['P60'] });
  });
  async function photo(width, height) {
    const grain = await sharp({
      create: {
        width,
        height,
        channels: 3,
        background: '#888',
        noise: { type: 'gaussian', mean: 128, sigma: 30 },
      },
    })
      .png()
      .toBuffer();
    const scene = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#1565c0"/><stop offset="1" stop-color="#ffb300"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="50%" cy="50%" r="25%" fill="#c62828"/><text x="8%" y="20%" font-size="${width / 14}" font-family="${LATIN}" fill="#fff">Holiday 2026</text></svg>`;
    return sharp(Buffer.from(scene))
      .composite([{ input: grain, blend: 'soft-light' }])
      .jpeg({ quality: 96, chromaSubsampling: '4:4:4' })
      .toBuffer();
  }
  const album = await picturesPdf('album.pdf', [await photo(3000, 2200), await photo(2400, 3200)]);
  const albumBytes = (await readFile(album.path)).length;
  await step('make a photo album smaller, and say it lost quality', async () => {
    const reply = await job('pdf', [album], 'pdf', [{ type: 'compress', quality: 'medium' }]);
    const { bytes } = reply.files[0];
    check(bytes < albumBytes / 2, `${String(albumBytes)} to ${String(bytes)}`);
    check(reply.lossNotes?.includes('quality'), JSON.stringify(reply.lossNotes));
    expects({ pages: 2 });
  });
  await step('photo album under a named size', async () => {
    const reply = await job('pdf', [album], 'pdf', [{ type: 'compress', targetBytes: 400_000 }]);
    check(reply.files[0].bytes <= 400_000, String(reply.files[0].bytes));
    expects({ pages: 2 });
  });
  await step('a scan stored without loss gets smaller and stays readable', async () => {
    const page = await png(print(['Invoice number 4821', 'Paid in full on 12 March 2026']));
    const speckled = await sharp(page)
      .composite([
        {
          input: await sharp(await photo(1654, 2339))
            .png()
            .toBuffer(),
          blend: 'multiply',
        },
      ])
      .removeAlpha()
      .png()
      .toBuffer();
    const heavy = await picturesPdf('heavy.pdf', [speckled]);
    const reply = await job('pdf', [heavy], 'pdf', [{ type: 'compress', quality: 'medium' }]);
    check(reply.files[0].bytes < (await readFile(heavy.path)).length / 3, 'hardly smaller');
    expects({ pages: 1 });
  });
  await refuses('a size nothing can reach', 'TARGET_SIZE_UNREACHABLE', () =>
    send('pdf', [album], 'pdf', [{ type: 'compress', targetBytes: 2000 }]),
  );
  await refuses('a photo album without any loss', 'TARGET_SIZE_UNREACHABLE', () =>
    send('pdf', [album], 'pdf', [{ type: 'compress', quality: 'high' }]),
  );
  await refuses('a file that is as small as it gets', 'TARGET_SIZE_UNREACHABLE', async () => {
    const small = await job('pdf', [five], 'pdf', [{ type: 'rotate', degrees: 90 }]);
    const tight = place('tight.pdf');
    const args = ['--object-streams=generate', '--recompress-flate', '--compression-level=9'];
    tool('qpdf', [...args, small.files[0].path, tight.path]);
    return send('pdf', [tight], 'pdf', [{ type: 'compress', quality: 'medium' }]);
  });

  // Passwords
  const locked = place('locked.pdf');
  const passwords = ['--encrypt', secrets.p, 'owner', '256', '--'];
  tool('qpdf', [...passwords, five.path, locked.path]);
  await step('lock with an Arabic password', async () => {
    await job('pdf', [five], 'pdf', [lock], { secrets });
    expects({ pages: 5, password: secrets.p, words: ['ONE', 'FIVE'] });
  });
  await step('unlock with the right password', async () => {
    const reply = await job('pdf', [locked], 'pdf', [unlock], { secrets });
    same(wordsOf(reply.files[0].path).length, 5);
    expects({ pages: 5, words: ['FIVE'] });
  });
  await refuses('unlock with a wrong password', 'WRONG_PASSWORD', () =>
    send('pdf', [locked], 'pdf', [unlock], { secrets: { p: 'nope' } }),
  );
  await refuses('a locked file without a password', 'PASSWORD_REQUIRED', () =>
    send('pdf', [locked], 'txt'),
  );
  await refuses('a locked scan sent to recognition', 'PASSWORD_REQUIRED', () =>
    send('ocr', [locked], 'txt'),
  );
  await refuses(
    'a password with a line break',
    'CONVERSION_FAILED',
    () => send('pdf', [five], 'pdf', [lock], { secrets: { p: 'a\nb' } }),
    { reason: 'password_unusable' },
  );
  const restricted = place('restricted.pdf');
  const limits = ['--encrypt', '', 'owner-pass', '256', '--modify=none', '--extract=n', '--'];
  tool('qpdf', [...limits, five.path, restricted.path]);
  await refuses('a file its owner protected against copying', 'PROTECTED_CONTENT', () =>
    send('pdf', [restricted], 'txt'),
  );
  await refuses('recognition does not get around that protection', 'PROTECTED_CONTENT', () =>
    send('ocr', [restricted], 'docx'),
  );
  await step('the owner password lifts the limits its owner set', async () => {
    const owner = { secrets: { p: 'owner-pass' } };
    const reply = await job('pdf', [restricted], 'pdf', [unlock], owner);
    check(/Encrypted:\s+no/u.test(toolText('pdfinfo', [reply.files[0].path])), 'still locked');
    expects({ pages: 5, words: ['ONE'] });
  });
  await step('an old 40-bit file opens with its password', async () => {
    const old = place('old.pdf');
    const args = ['--allow-weak-crypto', '--encrypt', 'abc', 'abc', '40', '--'];
    tool('qpdf', [...args, five.path, old.path]);
    await job('pdf', [old], 'txt', [unlock], { secrets: { p: 'abc' } });
  });

  // Page numbers and watermark
  await step('page numbers on every page, the turned and the wide one too', async () => {
    const mixed = await pdf('mixed.pdf', ['A', 'B', 'C'], {
      change: (document) => {
        document.getPage(1).setRotation(degrees(90));
        document.getPage(2).setSize(842, 595);
      },
    });
    const reply = await job('pdf', [mixed], 'pdf', [{ type: 'page_numbers' }]);
    const pages = textOf(reply.files[0].path).split('\f').slice(0, 3);
    same(
      pages.map((text) => text.trim().split(/\s+/u).sort()[0]),
      ['1', '2', '3'],
    );
    expects({ pages: 3, words: ['A', '3'] });
  });
  await step('page numbers after a merge count through', async () => {
    const ops = [{ type: 'merge' }, { type: 'page_numbers', start: 11 }];
    const reply = await job('pdf', [contract, annex, invoice], 'pdf', ops);
    check(/INVOICE\s+14/u.test(textOf(reply.files[0].path)), textOf(reply.files[0].path));
  });
  for (const [name, text] of [
    ['Latin', 'DRAFT - do not copy'],
    ['Chinese', '草稿'],
    ['Arabic', 'مسودة سرية'],
    ['Hindi', 'प्रारूप'],
  ]) {
    await step(`${name} watermark over every page, text still readable`, async () => {
      const reply = await job('pdf', [five], 'pdf', [{ type: 'watermark', text }]);
      same(wordsOf(reply.files[0].path).length, 5);
      expects({ pages: 5, words: ['ONE'] });
    });
  }
  await step('watermark and page numbers together', async () => {
    const ops = [{ type: 'watermark', text: '草稿' }, { type: 'page_numbers' }];
    await job('pdf', [contract], 'pdf', ops);
    expects({ pages: 2, words: ['CONTRACT 1', '2'] });
  });
  await refuses(
    'a watermark of blanks',
    'CONVERSION_FAILED',
    () => send('pdf', [five], 'pdf', [{ type: 'watermark', text: '  \n ' }]),
    { reason: 'watermark_unusable' },
  );

  // Forms
  const form = await pdf('form.pdf', ['Application'], {
    change: (document) => {
      const [page, fields] = [document.getPage(0), document.getForm()];
      const add = (field, y, width, height) => field.addToPage(page, { x: 60, y, width, height });
      add(fields.createTextField('name'), 650, 300, 30);
      add(fields.createTextField('born'), 600, 300, 30);
      const about = fields.createTextField('about');
      about.enableMultiline();
      add(about, 450, 400, 120);
      add(fields.createCheckBox('agree'), 400, 20, 20);
      const city = fields.createDropdown('city');
      city.addOptions(['Cairo', 'Paris']);
      add(city, 350, 200, 25);
    },
  });
  const values = (value) => file('values.json', JSON.stringify(value));
  await step('fill a form', async () => {
    const data = await values({
      name: 'Zoë Müller',
      born: '02/03/1990',
      agree: true,
      city: 'Paris',
    });
    await job('pdf', [form, data], 'pdf', mailMerge);
    expects({ pages: 1, words: ['Zoë Müller', '02/03/1990', 'Paris'] });
  });
  for (const [language, name, about] of [
    [
      'Vietnamese',
      'Nguyễn Văn An',
      'Tôi sống ở Hà Nội. Cộng hòa xã hội chủ nghĩa Việt Nam, đường Trần Hưng Đạo.',
    ],
    [
      'Arabic',
      'محمد عبد الله',
      'أعمل مهندسًا في القاهرة منذ 2015، وأسكن في شارع التحرير رقم 12 بجوار المكتبة العامة.',
    ],
    ['Japanese', '山田太郎', '東京都に住んでいます。'],
  ]) {
    await step(`fill a form in ${language}`, async () => {
      const data = await values({ name, about, born: '1990' });
      const reply = await job('pdf', [form, data], 'pdf', mailMerge);
      const filled = await PDFDocument.load(await readFile(reply.files[0].path));
      same(filled.getForm().getTextField('name').getText(), name);
      expects({ pages: 1, words: ['1990'] });
    });
  }
  await step('one filled form per row of a table', async () => {
    const rows = 'name,agree,city\nMona,yes,Cairo\nOmar,no,Paris\nLina,x,Cairo\n';
    const reply = await job('pdf', [form, await file('people.csv', rows)], 'pdf', mailMerge);
    const names = ['Mona', 'Omar', 'Lina'];
    same(
      reply.files.map((item) => names.find((name) => textOf(item.path).includes(name))),
      names,
    );
  });
  for (const [name, source, content, reason] of [
    ['a field the form does not have', form, '{"salary":"5"}', 'unknown_field'],
    ['a choice the list does not offer', form, '{"city":"Rome"}', 'field_value_rejected'],
    ['a PDF without a form', five, '{"name":"x"}', 'no_form_fields'],
    ['values that are not a table', form, '{"name":', 'form_data_invalid'],
  ]) {
    await refuses(
      name,
      'CONVERSION_FAILED',
      async () => send('pdf', [source, await file('values.json', content)], 'pdf', mailMerge),
      { reason },
    );
  }

  // Text and pictures out
  await step('text of a PDF', async () => {
    const reply = await job('pdf', [five], 'txt');
    const words = (await kit.textOf(reply.files[0])).match(/[A-Z]{3,}/gu);
    same(words, ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE']);
  });
  for (const [language, words] of [
    ['Arabic', ['فاتورة', 'رقم', '4821', 'مدفوعة', 'بالكامل']],
    ['Hebrew', ['חשבונית', 'מספר', '17', 'שולמה']],
  ]) {
    await step(`${language} text comes out in reading order`, async () => {
      const source = drawnPdf(`${language}.pdf`);
      const reply = await job('pdf', [source], 'txt');
      const text = unmarked(await kit.textOf(reply.files[0]));
      check(text.includes(words.join(' ')), JSON.stringify(text));
    });
  }
  await refuses('text of a scan', 'CONVERSION_FAILED', () => send('pdf', [album], 'txt'), {
    reason: 'no_text_layer',
  });
  await step('pages to PNG, in order', async () => {
    const reply = await job('pdf', [five], 'png');
    same(reply.files.length, 5);
    const { width, height } = await sharp(await readFile(reply.files[0].path)).metadata();
    same([width, height], [1240, 1755]);
  });
  await step('a chosen page to JPG at the resolution the admin set', async () => {
    const settings = { 'convert.pdf.renderDpi': 72 };
    const ops = [{ type: 'pages', ranges: [range(2)] }];
    const reply = await job('pdf', [five], 'jpg', ops, { settings });
    const { width, format } = await sharp(await readFile(reply.files[0].path)).metadata();
    same([reply.files.length, width, format], [1, 595, 'jpeg']);
  });
  await step('Arabic and Chinese pages draw their letters', async () => {
    const arabicPage = drawnPdf('ar.pdf');
    await job('pdf', [arabicPage], 'png');
    await job('pdf', [drawnPdf('zh.pdf')], 'png');
  });
  await refuses(
    'more page pictures than allowed',
    'LIMIT_EXCEEDED',
    () => send('pdf', [sixty], 'png'),
    { limit: 20, got: 60 },
  );
  await refuses(
    'a page too big to draw',
    'LIMIT_EXCEEDED',
    async () => send('pdf', [await pdf('poster.pdf', ['X'], { size: [14_000, 14_000] })], 'png'),
    { limit: 40_000_000 },
  );

  // Recognition
  const english = await png(
    print(['Invoice number 4821', 'Paid in full on 12 March 2026', 'Total 1,250.00 EUR']),
  );
  const arabic = await png(
    print(['فاتورة رقم 4821', 'تم السداد بالكامل', 'شكرا لتعاملكم معنا'], {
      font: ARABIC,
      rightToLeft: true,
    }),
  );
  const scan = await picturesPdf('scan.pdf', [english, arabic]);
  async function reads(reply, ...words) {
    const text = await kit.textOf(reply.files[0]);
    for (const word of words) check(text.includes(word), `no ${word} in ${JSON.stringify(text)}`);
    return text;
  }
  await step('scanned PDF, English and Arabic pages, to text', async () => {
    const reply = await job('ocr', [scan], 'txt');
    await reads(reply, 'Invoice number 4821', 'Paid in full', 'فاتورة', 'بالكامل');
    same([reply.info.ocr.recognisedPages, reply.info.ocr.emptyPages], [2, []]);
  });
  await step('scanned PDF made searchable, same page size', async () => {
    const reply = await job('ocr', [scan], 'pdf');
    const text = unmarked(textOf(reply.files[0].path));
    check(text.includes('4821') && text.includes('بالكامل'), text);
    expects({ pages: 2, words: ['Invoice', '4821'], sizes: ['595x842', '595x842'] });
  });
  await refuses(
    'a PDF that is searchable already',
    'UNSUPPORTED_SOURCE',
    () => send('ocr', [five], 'pdf'),
    { reason: 'already_searchable' },
  );
  await step('scanned PDF to Word, right to left kept', async () => {
    await job('ocr', [scan], 'docx');
    expects({ docx: ['Invoice number 4821', 'فاتورة'], rightToLeft: true });
  });
  await step('a sideways scan is read upright', async () => {
    const turned = await sharp(english).rotate(90).png().toBuffer();
    await reads(await job('ocr', [await file('turned.png', turned)], 'txt'), 'Invoice number 4821');
  });
  await step('one page of a scan', async () => {
    const reply = await job('ocr', [scan], 'txt', [{ type: 'pages', ranges: [range(2)] }]);
    check(!(await reads(reply, 'فاتورة')).includes('Invoice'), 'page 1 too');
  });
  await step('a typed page beside a scanned one', async () => {
    const both = await pdf('both.pdf', ['TYPED PAGE'], {
      change: async (document) => {
        const image = await document.embedPng(english);
        document.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
      },
    });
    const reply = await job('ocr', [both], 'md');
    await reads(reply, 'TYPED PAGE', 'Invoice number 4821');
    same([reply.info.ocr.textLayerPages, reply.info.ocr.recognisedPages], [1, 1]);
  });
  await step('two photos of pages to one document, in the order named', async () => {
    const pictures = [await file('b.png', arabic), await file('a.png', english)];
    const reply = await job('ocr', pictures, 'txt', [{ type: 'merge', order: [2, 1] }]);
    const text = await reads(reply, 'Invoice', 'فاتورة');
    check(text.indexOf('Invoice') < text.indexOf('فاتورة'), text);
  });
  await refuses(
    'a blank page',
    'VERIFY_FAILED',
    async () => send('ocr', [await file('blank.png', await png(print([])))], 'txt'),
    { check: 'ocr_no_text' },
  );
  await refuses('a photo without a word', 'VERIFY_FAILED', async () => {
    const sky =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><defs><linearGradient id="g" y2="1"><stop stop-color="#58a"/><stop offset="1" stop-color="#cde"/></linearGradient></defs><rect width="1200" height="900" fill="url(#g)"/><circle cx="900" cy="250" r="90" fill="#fe8"/></svg>';
    const picture = await sharp(Buffer.from(sky)).jpeg().toBuffer();
    return send('ocr', [await file('sky.jpg', picture)], 'txt');
  });
  await refuses(
    'more pages than recognition takes',
    'LIMIT_EXCEEDED',
    () => send('ocr', [sixty], 'txt'),
    { max: 20, got: 60 },
  );

  // A photo of a table
  const rows = [
    ['Item', 'Qty', 'Price'],
    ['Paper A4', '12', '4.50'],
    ['Black ink', '3', '19.99'],
    ['Stapler', '1', '7.25'],
    ['Folders blue', '40', '0.80'],
  ];
  const columns = [420, 200, 260];
  const sheet = await png(table({ rows, columns }));
  await step('photo of a table to a sheet with real numbers', async () => {
    await job('ocr', [await file('table.png', sheet)], 'xlsx');
    expects({ sheet: asCells(rows) });
  });
  await step('photo of a table to CSV', async () => {
    const reply = await job('ocr', [await file('table.png', sheet)], 'csv');
    const text = (await kit.textOf(reply.files[0])).replace('\uFEFF', '').trim();
    same(
      text.split('\n'),
      rows.map((row) => row.join(',')),
    );
  });
  await step('phone photo of a table: tilted, shadowed, blurred', async () => {
    const { width, height } = await sharp(sheet).metadata();
    const shade = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x2="1" y2="0.6"><stop stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.45"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
    const shaded = await sharp(sheet)
      .composite([{ input: Buffer.from(shade) }])
      .png()
      .toBuffer();
    const phone = await sharp(shaded)
      .rotate(3, { background: '#6b5a48' })
      .blur(0.8)
      .jpeg({ quality: 70 })
      .toBuffer();
    await job('ocr', [await file('phone.jpg', phone)], 'xlsx');
    // A misread cell is allowed only when the file itself says that it is doubtful.
    expects({ sheet: asCells(rows), doubtful: 1 });
  });
  await step('photo of a table with a dark header', async () => {
    const dark = table({ rows, columns })
      .replace(
        'fill="#fff"/>',
        'fill="#fff"/><rect x="40" y="40" width="880" height="90" fill="#1f3a5f"/>',
      )
      .replaceAll(/(<text[^>]*?)(>(?:Item|Qty|Price)<)/gu, '$1 fill="#fff"$2');
    await job('ocr', [await file('dark.png', await png(dark))], 'xlsx');
    expects({ sheet: asCells(rows) });
  });
  await step('photo of a table with Arabic digits', async () => {
    const cells = [
      ['الصنف', 'الكمية', 'السعر'],
      ['ورق', '١٢', '٤٥'],
      ['دفتر', '٣', '١٩٩'],
    ];
    const svg = table({ rows: cells, columns: [260, 220, 420], font: ARABIC, rightToLeft: true });
    await job('ocr', [await file('arqam.png', await png(svg))], 'xlsx');
    // Read by the engine's own digit reader; tesseract alone got four of these wrong.
    expects({ sheet: [cells[0], ['ورق', 12, 45], ['دفتر', 3, 199]] });
  });
  for (const output of ['csv', 'txt', 'pdf']) {
    await step(
      `numbers in Arabic digits that are not sure are named beside a ${output}`,
      async () => {
        const cells = [
          ['الصنف', 'الكمية', 'السعر'],
          ['ورق', '١٢', '٤٥'],
          ['دفتر', '٣٧', '١٩٩'],
        ];
        const svg = table({
          rows: cells,
          columns: [260, 220, 420],
          font: ARABIC,
          rightToLeft: true,
        });
        const picture = [await file('arqam.png', await png(svg))];
        // No reading is ever 100% sure, so with this setting every number has to be named.
        const { info } = await job('ocr', picture, output, [], {
          settings: { 'convert.ocr.numberConfidence': 100 },
        });
        const { count = 0, places = [] } = info.ocr.numbersToCheck ?? {};
        const isCell = output === 'csv';
        check(isCell ? places.join() === 'B2,C2,B3,C3' : count > 1, JSON.stringify(info.ocr));
      },
    );
  }
  await step('photo of an Arabic table, first column on the right', async () => {
    const cells = [
      ['الصنف', 'الكمية', 'السعر'],
      ['ورق', '12', '45'],
      ['حبر أسود', '3', '199'],
      ['دباسة', '1', '72'],
    ];
    const svg = table({ rows: cells, columns: [260, 220, 420], font: ARABIC, rightToLeft: true });
    await job('ocr', [await file('jadwal.png', await png(svg))], 'xlsx');
    expects({ sheet: asCells(cells) });
  });
  await step('a table without lines', async () => {
    const plain = await png(table({ rows, columns, ruled: false }));
    await job('ocr', [await file('plain.png', plain)], 'xlsx');
    expects({ sheet: asCells(rows) });
  });
  await step('a table with thousands and an empty cell', async () => {
    const cells = [
      ['Account', 'January', 'February'],
      ['Rent', '1,200.00', '1,200.00'],
      ['Travel', '', '350.75'],
      ['Sales', '12,480', '9,015'],
    ];
    const picture = await png(table({ rows: cells, columns: [320, 320, 320] }));
    await job('ocr', [await file('money.png', picture)], 'xlsx');
    expects({
      sheet: [cells[0], ['Rent', 1200, 1200], ['Travel', null, 350.75], ['Sales', 12_480, 9015]],
    });
  });
  await refuses(
    'a letter is not a table',
    'VERIFY_FAILED',
    async () => send('ocr', [await file('letter.png', english)], 'xlsx'),
    { check: 'ocr_no_table' },
  );

  // Broken, hostile and awkward files
  const whole = await readFile(five.path);
  await refuses('half a PDF', 'SOURCE_CORRUPT', async () =>
    send('pdf', [await file('cut.pdf', whole.subarray(0, 300))], 'png'),
  );
  await refuses('a web page called .pdf', 'SOURCE_CORRUPT', async () =>
    send('pdf', [await file('page.pdf', '<html><body>hello</body></html>')], 'txt'),
  );
  await refuses('a broken scan', 'SOURCE_CORRUPT', async () =>
    send('ocr', [await file('cut.png', english.subarray(0, 500))], 'txt'),
  );
  await step('a PDF whose index is damaged is repaired', async () => {
    const texts = ['ONE', 'TWO', 'THREE'];
    const source = await pdf('source.pdf', texts, { save: { useObjectStreams: false } });
    const text = (await readFile(source.path, 'latin1')).replace(
      /startxref\s+\d+/u,
      'startxref\n7',
    );
    const damaged = await file('damaged.pdf', Buffer.from(text, 'latin1'));
    const reply = await job('pdf', [damaged], 'pdf', [{ type: 'pages', ranges: [range(1, 2)] }]);
    same(wordsOf(reply.files[0].path), ['ONE', 'TWO']);
  });
  await step('scripts, launchers and hidden files are taken out', async () => {
    const hostile = await pdf('hostile.pdf', ['SAFE TEXT'], {
      save: { useObjectStreams: false },
      change: async (document) => {
        document.addJavaScript('x', 'app.alert("SECRETJS")');
        const mimeType = 'application/octet-stream';
        await document.attach(Buffer.from('SECRETFILE'), 'payload.exe', { mimeType });
        const launch = document.context.obj({ S: 'Launch', F: PDFString.of('SECRETLAUNCH') });
        document.catalog.set(PDFName.of('OpenAction'), launch);
        document.setAuthor('SECRETAUTHOR');
      },
    });
    const reply = await job('pdf', [hostile], 'pdf', [{ type: 'metadata', keep: false }]);
    const plain = toolText('qpdf', ['--qdf', reply.files[0].path, '-']);
    check(!/SECRET|JavaScript|Launch|EmbeddedFile/u.test(plain), 'still there');
    expects({ pages: 1, words: ['SAFE TEXT'] });
  });
  await step('author kept only when asked', async () => {
    const signed = await pdf('signed.pdf', ['X'], {
      change: (document) => document.setAuthor('Mona Adel'),
    });
    const authorIn = (reply) => toolText('pdfinfo', [reply.files[0].path]).includes('Mona Adel');
    const kept = await job('pdf', [signed], 'pdf', [{ type: 'metadata', keep: true }]);
    const dropped = await job('pdf', [signed], 'pdf', [{ type: 'rotate', degrees: 180 }]);
    same([authorIn(kept), authorIn(dropped)], [true, false]);
  });
  await step('what was cropped away stays away in pictures', async () => {
    const cropped = await pdf('cropped.pdf', ['VISIBLE'], {
      change: (document) => {
        const page = document.getPage(0);
        page.drawRectangle({ x: 0, y: 0, width: 595, height: 200, color: rgb(1, 0, 0) });
        page.setCropBox(0, 400, 595, 442);
      },
    });
    const picture = await readFile((await job('pdf', [cropped], 'png')).files[0].path);
    const [red, green] = (await sharp(picture).stats()).channels;
    check(red.mean - green.mean < 1, 'the red block shows');
    same((await sharp(picture).metadata()).height, 921);
  });
  await refuses(
    'more pages than a job takes',
    'LIMIT_EXCEEDED',
    () => {
      const settings = { 'convert.maxPages': 10 };
      return send('pdf', [sixty], 'pdf', [{ type: 'rotate', degrees: 90 }], { settings });
    },
    { limit: 10, got: 60 },
  );
  await refuses('PDF export switched off by the admin', 'ENGINE_UNAVAILABLE', () =>
    send('pdf', [five], 'txt', [], { settings: { 'convert.pdf.export.enabled': false } }),
  );
  await step('five hundred pages', async () => {
    const long = await pdf(
      'long.pdf',
      Array.from({ length: 500 }, (_, index) => `L${String(index + 1)}`),
    );
    const reply = await job('pdf', [long], 'pdf', [{ type: 'pages', ranges: [range(1, 499)] }]);
    same(pagesOf(reply.files[0].path), 499);
  });
}
