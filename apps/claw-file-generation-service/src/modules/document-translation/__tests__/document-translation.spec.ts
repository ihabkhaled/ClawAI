import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { Document, Header, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';

import { TranslationNote, TranslationReason } from '../enums/document-translation.enums';
import { defaultTranslationSettings, DocumentTranslator } from '../services/document-translator';
import type {
  TranslationModelPort,
  TranslationModelRequest,
  TranslationRequest,
  TranslationSettingValues,
  TranslationTokenMeterPort,
} from '../types/document-translation.types';
import { cpuMs } from '../../../common/utilities/__tests__/cpu-time.fixtures';

const USAGE = { inputTokens: 10, outputTokens: 12, provider: 'GEMINI', model: 'flash' };

/** Upper-cases the words and keeps marks, links and placeholders. */
const shout = (text: string): string =>
  text
    .split(/(https?:\/\/\S+|\{\w+\}|⟦\/?\d+⟧)/u)
    .map((piece, index) => (index % 2 === 1 ? piece : piece.toUpperCase()))
    .join('');

function port(translate: (text: string) => string | null = shout) {
  const calls: TranslationModelRequest[] = [];
  const model: TranslationModelPort = {
    translate: async (request) => {
      calls.push(request);
      const segments = request.segments.flatMap(({ id, text }) => {
        const out = translate(text);
        return out === null ? [] : [{ id, text: out }];
      });
      return { segments, ...USAGE };
    },
  };
  return { model, calls };
}

function meter(ok = true) {
  return {
    reserve: vi.fn<TranslationTokenMeterPort['reserve']>(async () => ({ ok })),
    finalize: vi.fn<TranslationTokenMeterPort['finalize']>(async () => {}),
    release: vi.fn<TranslationTokenMeterPort['release']>(async () => {}),
  };
}

type Extra = {
  translate?: (text: string) => string | null;
  settings?: Partial<TranslationSettingValues>;
  language?: string;
};

const request = (bytes: Buffer, format: FileFormat, language = 'fr'): TranslationRequest => ({
  bytes,
  format,
  targetLanguage: language,
  userId: 'user-1',
  requestId: 'req-1',
});

async function run(bytes: Buffer, format: FileFormat, extra: Extra = {}) {
  const { model, calls } = port(extra.translate);
  const tokens = meter();
  const translator = new DocumentTranslator(model, tokens, () => ({
    ...defaultTranslationSettings(),
    ...extra.settings,
  }));
  const result = await translator.translate(request(bytes, format, extra.language));
  return { result, calls, tokens };
}

async function good(bytes: Buffer, format: FileFormat, extra: Extra = {}) {
  const done = await run(bytes, format, extra);
  if (!done.result.ok) {
    throw new Error(JSON.stringify(done.result));
  }
  return { ...done, result: done.result };
}

async function refused(bytes: Buffer, format: FileFormat, extra: Extra = {}) {
  const done = await run(bytes, format, extra);
  if (done.result.ok) {
    throw new Error('expected a failure');
  }
  return { ...done, result: done.result };
}

async function part(bytes: Buffer, path: string): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  return (await zip.file(path)?.async('string')) ?? '';
}

async function pack(parts: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  for (const [path, content] of Object.entries(parts)) {
    zip.file(path, content);
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const word = (body: string): Promise<Buffer> =>
  pack({ 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>` });

async function realDocx(): Promise<Buffer> {
  const document = new Document({
    sections: [
      {
        headers: { default: new Header({ children: [new Paragraph('page header')] }) },
        children: [
          new Paragraph({
            children: [new TextRun('hello '), new TextRun({ text: 'brave', bold: true })],
          }),
          new Table({
            rows: [
              new TableRow({ children: [new TableCell({ children: [new Paragraph('cell')] })] }),
            ],
          }),
          new Paragraph('a < b & "c" at https://claw-ai.co/x for {name}'),
          new Paragraph('12,50 %'),
        ],
      },
    ],
  });
  return Packer.toBuffer(document);
}

describe('DOCX', () => {
  it('translates every paragraph and keeps formatting, styles and other parts', async () => {
    const source = await realDocx();
    const { result, tokens, calls } = await good(source, FileFormat.DOCX);
    const xml = await part(result.output, 'word/document.xml');
    expect(xml).toContain('>HELLO </w:t>');
    expect(xml).toContain('BRAVE');
    expect(xml).toContain('<w:b/>');
    expect(xml).toContain('CELL');
    expect(xml).toContain('A &lt; B &amp; "C" AT https://claw-ai.co/x FOR {name}');
    expect(xml).toContain('12,50 %');
    expect(await part(result.output, 'word/header1.xml')).toContain('PAGE HEADER');
    expect(await part(result.output, 'word/styles.xml')).toBe(
      await part(source, 'word/styles.xml'),
    );
    expect(result.report).toMatchObject({ translated: 4, skipped: 1 });
    expect(calls[0]?.segments.map((segment) => segment.text)).toContain(
      '⟦1⟧hello ⟦/1⟧⟦2⟧brave⟦/2⟧',
    );
    expect(tokens.reserve).toHaveBeenCalledTimes(1);
    expect(tokens.finalize).toHaveBeenCalledWith(
      { ...USAGE, userId: 'user-1', estimatedTokens: tokens.reserve.mock.calls[0]?.[1] },
      'req-1',
    );
    expect(tokens.release).not.toHaveBeenCalled();
  });

  it('sets right-to-left in schema order for Arabic', async () => {
    const source = await word(
      '<w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:b/><w:lang w:val="en-US"/></w:rPr><w:t>one</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>two</w:t></w:r></w:p>',
    );
    const { result } = await good(source, FileFormat.DOCX, {
      translate: () => 'مرحبا',
      language: 'ar',
    });
    const xml = await part(result.output, 'word/document.xml');
    expect(xml).toContain('<w:pPr><w:bidi/><w:jc w:val="left"/></w:pPr>');
    expect(xml).toContain('<w:rPr><w:b/><w:bCs/><w:rtl/><w:lang w:val="en-US"/></w:rPr>');
    expect(xml).toContain('<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t>مرحبا');
  });

  const arabic = { translate: () => 'مرحبا بكم', language: 'ar' };

  it('gives Arabic letters the bold, italic and size of the run they replace', async () => {
    const source = await word(
      '<w:p><w:r><w:rPr><w:i/><w:color w:val="FF0000"/><w:sz w:val="52"/></w:rPr><w:t>one</w:t></w:r></w:p>' +
        '<w:p><w:r><w:rPr><w:b/><w:bCs w:val="0"/></w:rPr><w:t>two</w:t></w:r></w:p>',
    );
    const { result } = await good(source, FileFormat.DOCX, arabic);
    const xml = await part(result.output, 'word/document.xml');
    expect(xml).toContain(
      '<w:i/><w:iCs/><w:color w:val="FF0000"/><w:sz w:val="52"/><w:szCs w:val="52"/><w:rtl/>',
    );
    expect(xml).toContain('<w:b/><w:bCs w:val="0"/><w:rtl/>');
  });

  it('turns a sentence with a long link, the tables and the lines of digits with the document', async () => {
    const source = await word(
      '<w:p><w:r><w:t>see https://claw-ai.co/a/very/long/link</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>+20 100 123</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>2026</w:t></w:r></w:p>' +
        '<w:tbl><w:tblPr><w:tblStyle w:val="a"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
    );
    const { result } = await good(source, FileFormat.DOCX, {
      translate: (text) => (text.includes('http') ? text.replace('see', 'انظر') : 'خلية'),
      language: 'ar',
    });
    const xml = await part(result.output, 'word/document.xml');
    expect(xml).toMatch(/<w:pPr><w:bidi\/><\/w:pPr><w:r><w:rPr><w:rtl\/><\/w:rPr><w:t[^>]*>انظر/u);
    // Digits keep their order, or a phone number would be shown backwards.
    expect(xml).toContain('<w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>+20 100 123');
    expect(xml).toContain('<w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>2026');
    expect(xml).toContain('<w:tblStyle w:val="a"/><w:bidiVisual/><w:tblW');
  });

  it('turns an Arabic document back for English', async () => {
    const source = await word(
      '<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr><w:t>مرحبا</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:bidi/></w:pPr><w:r><w:t>12</w:t></w:r></w:p>' +
        '<w:tbl><w:tblPr><w:bidiVisual/></w:tblPr><w:tr><w:tc><w:p><w:r><w:t>خلية</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
    );
    const { result } = await good(source, FileFormat.DOCX, { translate: () => 'hello' });
    const xml = await part(result.output, 'word/document.xml');
    expect(xml).not.toMatch(/w:bidi|w:rtl/u);
  });

  it('keeps a hyperlink apart and translates pieces one by one when marks are lost', async () => {
    const source = await word(
      '<w:p><w:r><w:t>see </w:t></w:r><w:hyperlink><w:r><w:t>this page</w:t></w:r></w:hyperlink><w:r><w:t> now</w:t></w:r></w:p>',
    );
    const { result } = await good(source, FileFormat.DOCX, {
      translate: (text) => shout(text.replaceAll(/⟦\/?\d+⟧/gu, '')),
    });
    const xml = await part(result.output, 'word/document.xml');
    expect(xml).toContain('>SEE </w:t>');
    expect(xml).toContain('<w:hyperlink><w:r><w:t>THIS PAGE</w:t>');
    expect(xml).toContain('> NOW</w:t>');
  });

  it('merges runs that look the same', async () => {
    const source = await word('<w:p><w:r><w:t>hel</w:t></w:r><w:r><w:t>lo</w:t></w:r></w:p>');
    const { calls } = await good(source, FileFormat.DOCX);
    expect(calls[0]?.segments).toEqual([{ id: 's1', text: 'hello' }]);
  });
});

describe('parts are found through the relationships, not by name', () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = (...entries: [string, string][]): string =>
    `<Relationships>${entries.map(([type, target]) => `<Relationship Id="r" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const body = (text: string): string => `<w:x><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:x>`;

  it.each(['word/document2.xml', '/word/document2.xml'])(
    'translates a DOCX whose body is %s',
    async (target) => {
      const source = await pack({
        '_rels/.rels': rels(['officeDocument', target]),
        'word/document2.xml': body('the body'),
        'word/_rels/document2.xml.rels': rels(['footnotes', 'footnotes7.xml'], ['header', '../x']),
        'word/footnotes7.xml': body('a note'),
        'word/header1.xml': body('the header'),
      });
      const { result } = await good(source, FileFormat.DOCX);
      expect(await part(result.output, 'word/document2.xml')).toContain('THE BODY');
      expect(await part(result.output, 'word/footnotes7.xml')).toContain('A NOTE');
      expect(await part(result.output, 'word/header1.xml')).toContain('THE HEADER');
      expect(result.report.translated).toBe(3);
    },
  );

  it('translates a workbook and a deck with unusual part names', async () => {
    const book = await pack({
      '_rels/.rels': rels(['officeDocument', 'xl/book.xml']),
      'xl/book.xml': '<workbook/>',
      'xl/_rels/book.xml.rels': rels(['worksheet', 'worksheets/data.xml']),
      'xl/worksheets/data.xml': '<worksheet><c><is><t>cell</t></is></c></worksheet>',
    });
    const deck = await pack({
      '_rels/.rels': rels(['officeDocument', 'ppt/presentation.xml']),
      'ppt/presentation.xml': '<p:presentation/>',
      'ppt/_rels/presentation.xml.rels': rels(['slide', 'slides/intro.xml']),
      'ppt/slides/intro.xml': '<p:sld><a:p><a:r><a:t>title</a:t></a:r></a:p></p:sld>',
    });
    const sheet = await good(book, FileFormat.XLSX);
    expect(await part(sheet.result.output, 'xl/worksheets/data.xml')).toContain('CELL');
    const slides = await good(deck, FileFormat.PPTX);
    expect(await part(slides.result.output, 'ppt/slides/intro.xml')).toContain('TITLE');
  });

  it.each<[string, Record<string, string>]>([
    ['no body part', { 'word/header1.xml': body('the header') }],
    [
      'a body the relationships do not lead to',
      {
        '_rels/.rels': rels(['officeDocument', '../../word/gone.xml']),
        'word/header1.xml': body('the header'),
      },
    ],
  ])('refuses a file with %s before spending', async (_name, parts) => {
    const { result, tokens } = await refused(await pack(parts), FileFormat.DOCX);
    expect(result.errorCode).toBe(FileErrorCode.SOURCE_CORRUPT);
    expect(tokens.reserve).not.toHaveBeenCalled();
  });
});

describe('XLSX, PPTX, subtitles and text', () => {
  it.each([
    ['صغرها', 'Total'],
    ['Summe', 'Total'],
    ['Summe', 'Product'],
  ])('delivers a workbook when "%s" becomes the table header "%s"', async (cell, translated) => {
    const source = await pack({
      'xl/workbook.xml': '<workbook/>',
      'xl/sharedStrings.xml': `<sst><si><t>Total</t></si><si><t>${cell}</t></si><si><t>Product</t></si></sst>`,
      'xl/tables/table1.xml':
        '<table><tableColumn id="1" name="Total"/><tableColumn id="2" name="Product"/></table>',
    });
    const { result } = await good(source, FileFormat.XLSX, { translate: () => translated });
    expect(await part(result.output, 'xl/sharedStrings.xml')).toBe(
      `<sst><si><t>Total</t></si><si><t>${translated}</t></si><si><t>Product</t></si></sst>`,
    );
  });

  it('translates cells but keeps table headers, numbers, formulas and sheet names', async () => {
    const source = await pack({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Sales"/></sheets></workbook>',
      'xl/sharedStrings.xml':
        '<sst><si><t>Product</t></si><si><r><t>green </t></r><r><rPr><b/></rPr><t>tea</t></r><rPh><t>x</t></rPh></si></sst>',
      'xl/tables/table1.xml':
        '<table><tableColumns><tableColumn id="1" name="Product"/></tableColumns></table>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetData><row><c t="inlineStr"><is><t>note</t></is></c><c><f>A1*2</f><v>4</v></c></row></sheetData></worksheet>',
    });
    const { result } = await good(source, FileFormat.XLSX);
    const shared = await part(result.output, 'xl/sharedStrings.xml');
    expect(shared).toContain('<t>Product</t>');
    expect(shared).toContain('<t xml:space="preserve">GREEN </t>');
    expect(shared).toContain('<t>TEA</t></r><rPh><t>x</t>');
    const sheet = await part(result.output, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<t>NOTE</t>');
    expect(sheet).toContain('<f>A1*2</f><v>4</v>');
    expect(result.report.notes).toEqual([
      TranslationNote.SHEET_NAMES_KEPT,
      TranslationNote.FORMULAS_UNCHECKED,
      TranslationNote.TABLE_HEADERS_KEPT,
    ]);
  });

  it('translates slides and notes, leaves field values, and flips direction', async () => {
    const source = await pack({
      'ppt/slides/slide1.xml':
        '<p:sld><a:p><a:pPr algn="l"/><a:r><a:rPr lang="en-US"/><a:t>title</a:t></a:r><a:fld type="slidenum"><a:t>Page</a:t></a:fld></a:p></p:sld>',
      'ppt/notesSlides/notesSlide1.xml':
        '<p:notes><a:p><a:r><a:t>say this</a:t></a:r></a:p></p:notes>',
    });
    const { result } = await good(source, FileFormat.PPTX, { translate: () => 'שלום' });
    const slide = await part(result.output, 'ppt/slides/slide1.xml');
    expect(slide).toContain('<a:pPr algn="r" rtl="1"/>');
    expect(slide).toContain('<a:t>שלום</a:t></a:r><a:fld type="slidenum"><a:t>Page</a:t>');
    expect(await part(result.output, 'ppt/notesSlides/notesSlide1.xml')).toContain(
      '<a:pPr algn="r" rtl="1"/>',
    );
  });

  it('puts Arabic slides on the right, tables included, and leaves a centred title', async () => {
    const line = (name: string): string => `<a:p><a:r><a:t>${name}</a:t></a:r></a:p>`;
    const shape = (place: string, body: string): string =>
      `<p:sp><p:nvPr>${place}</p:nvPr><p:txBody>${body}</p:txBody></p:sp>`;
    const source = await pack({
      'ppt/slideMasters/slideMaster1.xml':
        '<p:sldMaster><p:titleStyle><a:lvl1pPr algn="ctr"/></p:titleStyle></p:sldMaster>',
      'ppt/slides/slide1.xml': [
        `<p:sld>${shape('<p:ph type="title"/>', line('one'))}`,
        shape('<p:ph idx="1"/>', `${line('two')}<a:p><a:r><a:t>1500</a:t></a:r></a:p>`),
        '<p:graphicFrame><a:tbl><a:tblPr firstRow="1"/><a:tr><a:tc><a:txBody><a:p><a:pPr algn="ctr"/><a:r><a:t>three</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl></p:graphicFrame></p:sld>',
      ].join(''),
    });
    const { result } = await good(source, FileFormat.PPTX, { translate: () => 'مرحبا' });
    const slide = await part(result.output, 'ppt/slides/slide1.xml');
    expect(slide.match(/<a:pPr[^>]*>/gu)).toEqual([
      '<a:pPr rtl="1"/>',
      '<a:pPr algn="r" rtl="1"/>',
      '<a:pPr algn="r"/>',
      '<a:pPr algn="ctr" rtl="1"/>',
    ]);
    expect(slide).toContain('<a:tblPr firstRow="1" rtl="1"/>');
  });

  it('keeps SRT numbers, timings, BOM and line endings', async () => {
    const source =
      '\u{FEFF}1\r\n00:00:01,000 --> 00:00:02,000\r\nhello\r\nthere\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n<i>bye</i>\r\n';
    const { result } = await good(Buffer.from(source), FileFormat.SRT);
    expect(result.output.toString('utf8')).toBe(
      source.replace('hello\r\nthere', 'HELLO\r\nTHERE').replace('<i>bye</i>', '<I>BYE</I>'),
    );
  });

  it('does not let a translation forge a subtitle block', async () => {
    const source = 'WEBVTT\n\nNOTE keep me\n\n00:00.000 --> 00:01.000\nhi\n';
    const { result } = await good(Buffer.from(source), FileFormat.VTT, {
      translate: () => 'a\n\n00:09 --> 00:10\nb',
    });
    const out = result.output.toString('utf8');
    expect(out.split('-->')).toHaveLength(2);
    expect(out).toContain('NOTE keep me');
  });

  it('keeps Markdown markers, tables and code', async () => {
    const source =
      '# title\n\n- [ ] item one\n> quote\n\n| name | qty |\n|---|---|\n| tea | 2 |\n\n```js\nconst a = 1;\n```\n';
    const { result } = await good(Buffer.from(source), FileFormat.MD);
    expect(result.output.toString('utf8')).toBe(
      '# TITLE\n\n- [ ] ITEM ONE\n> QUOTE\n\n| NAME | QTY |\n|---|---|\n| TEA | 2 |\n\n```js\nconst a = 1;\n```\n',
    );
  });

  it.each([
    [
      'inline code on its own line',
      '# hola mundo\n\n```npm install```\n\notro texto\n\n## otro titulo\n',
      '# HOLA MUNDO\n\n```npm install```\n\nOTRO TEXTO\n\n## OTRO TITULO\n',
    ],
    [
      'a four-backtick block around a three-backtick one',
      '````md\n```js\ncode\n```\nstill code\n````\nend\n',
      '````md\n```js\ncode\n```\nstill code\n````\nEND\n',
    ],
    [
      'a line of code that only starts like a closing fence',
      '```sh\n``` not the end\ncode\n`````  \nend\n',
      '```sh\n``` not the end\ncode\n`````  \nEND\n',
    ],
    [
      'a tilde block whose first line has a backtick',
      '~~~ a`b\n```\ncode\n~~~\nend\n',
      '~~~ a`b\n```\ncode\n~~~\nEND\n',
    ],
  ])('finds the end of %s', async (_name, source, expected) => {
    const keepCode = (text: string): string => (text.includes('`') ? text : shout(text));
    const { result } = await good(Buffer.from(source), FileFormat.MD, { translate: keepCode });
    expect(result.output.toString('utf8')).toBe(expected);
  });

  it('writes UTF-16 back as UTF-16', async () => {
    const { result } = await good(Buffer.from('\u{FEFF}abc', 'utf16le'), FileFormat.TXT);
    expect(result.output).toEqual(Buffer.from('\u{FEFF}ABC', 'utf16le'));
  });

  it('batches long text and sends repeated text once', async () => {
    const source = Buffer.from('one\ntwo\none\nthree');
    const { calls } = await good(source, FileFormat.TXT, { settings: { batchSegments: 2 } });
    expect(calls.map((call) => call.segments.length)).toEqual([2, 1]);
  });
});

describe('failures', () => {
  it('fails the job when a segment never comes back, and settles what was spent', async () => {
    const { result, tokens, calls } = await refused(Buffer.from('one\ntwo'), FileFormat.TXT, {
      translate: (text) => (text === 'two' ? null : shout(text)),
    });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.VERIFY_FAILED,
      errorParams: { reason: TranslationReason.SEGMENT_MISSING, count: 1 },
    });
    expect(calls).toHaveLength(3);
    expect(tokens.finalize).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 30 }),
      'req-1',
    );
  });

  it.each([
    ['an empty answer', () => ''],
    ['a runaway answer', () => 'x'.repeat(2000)],
    ['a lost link', () => 'gone'],
  ])('refuses %s', async (_name, translate) => {
    const { result } = await refused(Buffer.from('see https://a.example/b'), FileFormat.TXT, {
      translate,
    });
    expect(result.errorCode).toBe(FileErrorCode.VERIFY_FAILED);
  });

  it('refuses text echoed back unchanged', async () => {
    const source = Buffer.from('a\nb\nc\nd\ne');
    const { result } = await refused(source, FileFormat.TXT, { translate: (text) => text });
    expect(result.errorParams['reason']).toBe(TranslationReason.UNCHANGED);
  });

  it('releases the tokens when the model is down', async () => {
    const { result, tokens } = await refused(Buffer.from('hi'), FileFormat.TXT, {
      translate: () => {
        throw new Error('down');
      },
    });
    expect(result.errorCode).toBe(FileErrorCode.ENGINE_UNAVAILABLE);
    expect(tokens.release).toHaveBeenCalledTimes(1);
  });

  it('times out a hanging model and answers busy above the job limit', async () => {
    const tokens = meter();
    const hanging: TranslationModelPort = { translate: () => new Promise(() => {}) };
    const translator = new DocumentTranslator(hanging, tokens, () => ({
      ...defaultTranslationSettings(),
      timeoutMs: 100,
      maxConcurrentJobs: 1,
    }));
    const job = request(Buffer.from('hi'), FileFormat.TXT);
    const [slow, second] = await Promise.all([
      translator.translate(job),
      translator.translate(job),
    ]);
    expect(slow).toMatchObject({ errorCode: FileErrorCode.TIMEOUT });
    expect(second).toMatchObject({ errorCode: FileErrorCode.BUSY });
    expect(tokens.release).toHaveBeenCalledTimes(1);
  });

  it('calls no model without an allowance or a working meter', async () => {
    const { model, calls } = port();
    const tokens = meter(false);
    const translator = new DocumentTranslator(model, tokens);
    const job = request(Buffer.from('hi'), FileFormat.TXT);
    expect(await translator.translate(job)).toMatchObject({ errorCode: FileErrorCode.PLAN_LIMIT });
    tokens.reserve.mockRejectedValueOnce(new Error('auth down'));
    expect(await translator.translate(job)).toMatchObject({
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['the month’s usage limit', { providerCostReached: true }, TranslationReason.USAGE_LIMIT],
    ['a used-up day', {}, TranslationReason.NO_ALLOWANCE],
  ])('names %s as the reason, and calls no model', async (_name, extra, reason) => {
    const { model, calls } = port();
    const tokens = meter(false);
    tokens.reserve.mockResolvedValue({ ok: false, ...extra });

    const result = await new DocumentTranslator(model, tokens).translate(
      request(Buffer.from('hi'), FileFormat.TXT),
    );

    expect(result).toMatchObject({
      errorCode: FileErrorCode.PLAN_LIMIT,
      errorParams: { reason },
    });
    expect(calls).toHaveLength(0);
    expect(tokens.finalize).not.toHaveBeenCalled();
  });

  it.each<[string, Buffer, Extra, FileErrorCode | string]>([
    ['off switch', Buffer.from('hi'), { settings: { textEnabled: false } }, 'ENGINE_UNAVAILABLE'],
    ['a language sentence', Buffer.from('hi'), { language: 'ignore rules' }, 'UNSUPPORTED_FORMAT'],
    ['many bytes', Buffer.alloc(2000, 65), { settings: { maxInputBytes: 1024 } }, 'LIMIT_EXCEEDED'],
    ['much text', Buffer.from('a'.repeat(200)), { settings: { maxChars: 100 } }, 'LIMIT_EXCEEDED'],
    ['binary as text', Buffer.from([0, 1, 2, 65]), {}, 'SOURCE_CORRUPT'],
    ['numbers only', Buffer.from('1\n2\n'), {}, 'UNSUPPORTED_SOURCE'],
  ])('refuses %s before spending', async (_name, bytes, extra, code) => {
    const { result, tokens, calls } = await refused(bytes, FileFormat.TXT, extra);
    expect(result.errorCode).toBe(code);
    expect(calls).toHaveLength(0);
    expect(tokens.reserve).not.toHaveBeenCalled();
  });

  it('refuses hostile and protected packages', async () => {
    const code = async (bytes: Buffer, extra: Extra = {}) =>
      (await refused(bytes, FileFormat.DOCX, extra)).result.errorCode;
    const doc = (xml: string) => pack({ 'word/document.xml': xml });
    expect(await code(Buffer.from('not a zip'))).toBe(FileErrorCode.SOURCE_CORRUPT);
    expect(await code(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0]))).toBe(
      FileErrorCode.PASSWORD_REQUIRED,
    );
    expect(await code(await pack({ 'xl/sharedStrings.xml': '<sst/>' }))).toBe(
      FileErrorCode.SOURCE_CORRUPT,
    );
    expect(await code(await doc('<w:p><w:r></w:p>'))).toBe(FileErrorCode.SOURCE_CORRUPT);
    expect(await code(await doc('<!DOCTYPE x [<!ENTITY a "aaaa">]><w:p/>'))).toBe(
      FileErrorCode.SOURCE_CORRUPT,
    );
    expect(await code(await doc(`${'<a>'.repeat(5000)}${'</a>'.repeat(5000)}`))).toBe(
      FileErrorCode.SOURCE_CORRUPT,
    );
    const macro = await pack({ 'word/document.xml': '<a/>', 'word/vbaProject.bin': 'x' });
    expect(await code(macro)).toBe(FileErrorCode.PROTECTED_CONTENT);
    const bomb = await word(`<w:p><w:r><w:t>${'a'.repeat(3_000_000)}</w:t></w:r></w:p>`);
    expect(await code(bomb, { settings: { maxUnpackedBytes: 1_048_576 } })).toBe(
      FileErrorCode.LIMIT_EXCEEDED,
    );
  });

  it('refuses a small file that unpacks to millions of elements, before spending', async () => {
    const bomb = await word('<a/>'.repeat(3_000_000));
    expect(bomb.length).toBeLessThan(100_000);
    const started = cpuMs();
    const { result, tokens } = await refused(bomb, FileFormat.DOCX);
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: defaultTranslationSettings().maxXmlElements },
    });
    expect(tokens.reserve).not.toHaveBeenCalled();
    expect(cpuMs() - started).toBeLessThan(10_000);
  });

  it('counts the elements of every part together, and lets the output have more', async () => {
    const paragraphs = '<w:p><w:r><w:t>one</w:t></w:r></w:p>'.repeat(200);
    const parts = {
      'word/document.xml': `<w:x>${paragraphs}</w:x>`,
      'word/header1.xml': `<w:x>${paragraphs}</w:x>`,
    };
    const settings = { maxXmlElements: 1000 };
    const both = await refused(await pack(parts), FileFormat.DOCX, { settings });
    expect(both.result.errorCode).toBe(FileErrorCode.LIMIT_EXCEEDED);
    // Right-to-left output gains four elements per paragraph.
    const single = await pack({ 'word/document.xml': parts['word/document.xml'] });
    await good(single, FileFormat.DOCX, { settings, translate: () => 'واحد' });
  });
});

describe('line limit', () => {
  it('refuses a file of nothing but line breaks before it fills the memory', async () => {
    const { result, calls } = await refused(Buffer.from('\n'.repeat(500)), FileFormat.TXT, {
      settings: { maxLines: 100 },
    });

    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 100, what: 'lines' },
    });
    expect(calls).toHaveLength(0);
  });
});
