import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJob,
  type FileJobResult,
  FileLossNote,
  FileOpType,
} from '@claw/shared-types';
import {
  Document,
  ExternalHyperlink,
  FootnoteReferenceRun,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';
import { XMLValidator } from 'fast-xml-parser';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { EditReason } from '../enums/office-edit.enum';
import { officeEditEngine } from '../office-edit.engine';
import type { OfficePackage } from '../types/office-edit.types';
import { readPackage } from '../utilities/package.utility';
import { docx, rels, run, zipOf } from './office.fixture';

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

type Made = { result: FileJobResult; parts: OfficePackage; bytes: Buffer; pages: string[] };

async function convert(content: Buffer, change: Partial<FileJob> = {}): Promise<Made> {
  const { job, dispose } = await testJob({
    engine: FileEngineId.OFFICE_EDIT,
    inputs: [{ format: FileFormat.DOCX, content }],
    outputFormat: FileFormat.EPUB,
  });
  disposers.push(dispose);
  const result = await officeEditEngine.run({ ...job, ...change });
  if (!result.ok) {
    return { result, parts: new Map(), bytes: Buffer.alloc(0), pages: [] };
  }
  // oxlint-disable-next-line security/detect-non-literal-fs-filename -- the engine's own output
  const bytes = await readFile(result.outputs[0].path);
  const parts = await readPackage(bytes, { maxEntries: 1000, maxInflatedBytes: 10_000_000 });
  for (const [name, part] of parts) {
    if (/\.(?:xhtml|opf|xml)$/u.test(name)) {
      expect([name, XMLValidator.validate(part.toString('utf8'))]).toEqual([name, true]);
    }
  }
  const pages = [...parts]
    .filter(([name]) => name.includes('chapter'))
    .map(([, part]) => part.toString('utf8'));
  return { result, parts, bytes, pages };
}

const part = (made: Made, name: string): string => made.parts.get(name)?.toString('utf8') ?? '';
const png = (): Promise<Buffer> =>
  sharp({ create: { width: 8, height: 6, channels: 3, background: 'red' } })
    .png()
    .toBuffer();

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const paragraph = (inner: string, properties = ''): string =>
  `<w:p>${properties && `<w:pPr>${properties}</w:pPr>`}${inner}</w:p>`;

describe('a Word file as an ebook', () => {
  it('makes one chapter per main heading, with a table of contents and the file’s own title', async () => {
    const heading = (text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]) =>
      new Paragraph({ text, heading: level });
    const source = await Packer.toBuffer(
      new Document({
        title: 'The Garden & Us',
        creator: 'Mona Adel',
        sections: [
          {
            children: [
              heading('The Garden', HeadingLevel.TITLE),
              new Paragraph('A short foreword.'),
              heading('Spring', HeadingLevel.HEADING_1),
              new Paragraph('Seeds go in.'),
              heading('Soil', HeadingLevel.HEADING_2),
              new Paragraph('Keep it damp.'),
              heading('Summer', HeadingLevel.HEADING_1),
              new Paragraph('Everything grows.'),
            ],
          },
        ],
      }),
    );
    const made = await convert(source);
    expect(made.result).toMatchObject({
      ok: true,
      outputs: [{ format: FileFormat.EPUB, suggestedName: 'book.epub' }],
      lossNotes: [FileLossNote.LAYOUT],
    });
    expect(made.bytes.toString('latin1', 30, 58)).toBe('mimetypeapplication/epub+zip');
    expect(made.pages).toHaveLength(3);
    expect(made.pages[1]).toContain('<h1 id="s2">Spring</h1>');
    expect(made.pages[1]).toContain('<h2 id="s3">Soil</h2>');
    expect(made.pages[2]).toContain('Everything grows.');
    expect(part(made, 'OEBPS/content.opf')).toContain('<dc:title>The Garden &amp; Us</dc:title>');
    expect(part(made, 'OEBPS/content.opf')).toContain('Mona Adel');
    const nav = part(made, 'OEBPS/nav.xhtml');
    expect(nav).toContain('<a href="chapter-2.xhtml">Spring</a>');
    expect(nav).toContain('<a href="chapter-2.xhtml#s3">Soil</a>');
    expect(nav).toContain('Summer');
  });

  it('keeps emphasis, links, lists, tables, pictures and footnotes', async () => {
    const cell = (text: string, columnSpan = 1) =>
      new TableCell({ columnSpan, children: [new Paragraph(text)] });
    const listed = (text: string, level: number, reference = 'steps') =>
      new Paragraph({ text, numbering: { reference, level } });
    const source = await Packer.toBuffer(
      new Document({
        footnotes: { 1: { children: [new Paragraph('Measured in May.')] } },
        numbering: {
          config: [
            {
              reference: 'steps',
              levels: [
                { level: 0, format: LevelFormat.DECIMAL, text: '%1.' },
                { level: 1, format: LevelFormat.BULLET, text: '-' },
              ],
            },
          ],
        },
        sections: [
          {
            children: [
              new Paragraph({
                children: [
                  new TextRun('plain '),
                  new TextRun({ text: 'strong', bold: true }),
                  new TextRun({ text: 'slanted', italics: true }),
                  new TextRun({ text: '2', superScript: true }),
                  new FootnoteReferenceRun(1),
                  new ExternalHyperlink({
                    link: 'https://example.com/a?b=1&c=2',
                    children: [new TextRun('the site')],
                  }),
                ],
              }),
              listed('Dig', 0),
              listed('deep', 1),
              listed('Plant', 0),
              new Table({
                rows: [
                  new TableRow({ tableHeader: true, children: [cell('Month'), cell('Rain')] }),
                  new TableRow({ children: [cell('Dry season', 2)] }),
                ],
              }),
              new Paragraph({
                children: [
                  new ImageRun({
                    type: 'png',
                    data: await png(),
                    transformation: { width: 80, height: 60 },
                    altText: { name: 'red', title: 'red', description: 'A red "box"' },
                  }),
                ],
              }),
            ],
          },
        ],
      }),
    );
    const made = await convert(source);
    const page = made.pages.join('');
    expect(made.pages).toHaveLength(1);
    expect(page).toContain('<strong>strong</strong>');
    expect(page).toContain('<em>slanted</em>');
    expect(page).toContain('<sup>2</sup>');
    expect(page).toContain('<a href="https://example.com/a?b=1&amp;c=2">the site</a>');
    expect(page).toMatch(
      /<ol><li><p>Dig<\/p><ul><li><p>deep<\/p><\/li><\/ul><\/li><li><p>Plant<\/p><\/li><\/ol>/u,
    );
    expect(page).toContain('<th><p>Month</p></th>');
    expect(page).toContain('<td colspan="2"><p>Dry season</p></td>');
    expect(page).toMatch(/<aside[^>]*epub:type="footnote"[^>]*>.*Measured in May\./u);
    expect(page).toContain('alt="A red &quot;box&quot;"');
    const [, picture] = /<img src="([^"]+)"/u.exec(page) ?? [];
    expect(made.parts.get(`OEBPS/${picture ?? ''}`)).toEqual(await png());
    expect(part(made, 'OEBPS/content.opf')).toContain('media-type="image/png"');
    expect(made.result).not.toHaveProperty('info');
  });

  it('lays an Arabic book out from right to left, English lines apart', async () => {
    const source = await zipOf(
      docx(
        paragraph(run('الفصل الأول'), '<w:pStyle w:val="Heading1"/><w:bidi/>') +
          paragraph(run('كان يا ما كان في قديم الزمان'), '<w:bidi/>') +
          paragraph(run('An English line')),
      ),
    );
    const made = await convert(source);
    expect(made.pages[0]).toMatch(/<html[^>]* dir="rtl"/u);
    expect(made.pages[0]).toMatch(/<html[^>]* xml:lang="ar"/u);
    expect(made.pages[0]).toContain('<p dir="ltr">An English line</p>');
    expect(part(made, 'OEBPS/content.opf')).toContain('page-progression-direction="rtl"');
    expect(part(made, 'OEBPS/content.opf')).toContain('<dc:language>ar</dc:language>');
  });

  it('says so when a picture cannot be carried over', async () => {
    const drawing =
      '<w:r><w:drawing><wp:inline xmlns:wp="p"><wp:docPr id="1" name="x" descr="Sales by region"/><a:blip xmlns:a="a" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId5"/></wp:inline></w:drawing></w:r>';
    const source = await zipOf(
      docx(paragraph(run('Report')) + paragraph(drawing), {
        'word/_rels/document.xml.rels': rels(['rId5', 'image', 'media/a.emf']),
        'word/media/a.emf': 'not a web picture',
      }),
    );
    const made = await convert(source);
    expect(made.result).toMatchObject({ ok: true, info: { notes: ['ebookPicturesLeftOut'] } });
    expect(made.pages[0]).toContain('Sales by region');
    expect(made.pages[0]).not.toContain('<img');
  });

  it('leaves out deleted and hidden text and the printed table of contents', async () => {
    const source = await zipOf(
      docx(
        paragraph(run('Chapter one ..... 3'), '<w:pStyle w:val="TOC1"/>') +
          paragraph(
            `${run('Kept')}<w:ins>${run(' added')}</w:ins><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r><w:r><w:instrText>PAGEREF x</w:instrText></w:r>`,
          ),
      ),
    );
    const [page = ''] = (await convert(source)).pages;
    expect(page).toContain('Kept added');
    expect(page).not.toMatch(/gone|secret|PAGEREF|\.\.\.\./u);
  });

  it('merges vertically joined cells and keeps text boxes once', async () => {
    const cell = (text: string, properties = ''): string =>
      `<w:tc><w:tcPr>${properties}</w:tcPr>${paragraph(run(text))}</w:tc>`;
    const box = `<w:r><mc:AlternateContent xmlns:mc="m"><mc:Choice><w:drawing><w:txbxContent>${paragraph(run('Boxed'))}</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent>${paragraph(run('Boxed'))}</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
    const source = await zipOf(
      docx(
        `<w:tbl><w:tr>${cell('A', '<w:vMerge w:val="restart"/>')}${cell('1')}</w:tr><w:tr>${cell('', '<w:vMerge/>')}${cell('2')}</w:tr></w:tbl>${paragraph(run('Beside') + box)}`,
      ),
    );
    const [page = ''] = (await convert(source)).pages;
    expect(page).toContain('<tr><td rowspan="2"><p>A</p></td><td><p>1</p></td></tr>');
    expect(page).toContain('<tr><td><p>2</p></td></tr>');
    expect(page.match(/Boxed/gu)).toHaveLength(1);
  });

  it('keeps powers, fractions and roots, and the indents of code', async () => {
    const word = (text: string): string => `<m:r><m:t>${text}</m:t></m:r>`;
    const math = [
      `<m:sSup><m:e>${word('x')}</m:e><m:sup>${word('2')}</m:sup></m:sSup>`,
      word('='),
      `<m:f><m:num>${word('a')}</m:num><m:den>${word('b+1')}</m:den></m:f>`,
      `<m:rad><m:deg/><m:e>${word('y')}</m:e></m:rad>`,
    ].join('');
    const source = await zipOf(
      docx(
        paragraph(`<m:oMath xmlns:m="m">${math}</m:oMath>`) + paragraph(run('if:<w:x/>\n    go')),
      ),
    );
    const made = await convert(source);
    expect(made.pages[0]).toContain('<p>x<sup>2</sup>=(a)/(b+1)√(y)</p>');
    expect(made.pages[0]).toContain('<p>if:     go</p>');
    expect(part(made, 'OEBPS/style.css')).toContain('white-space: pre-wrap');
  });

  it('never makes markup, script links or bad characters out of the text', async () => {
    const source = await zipOf(
      docx(
        `${`<w:hyperlink r:id="rId9" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${run('click')}</w:hyperlink>`.replace(
          /^/u,
          '<w:p>',
        )}</w:p>${paragraph(run('&lt;script&gt;alert(1)&lt;/script&gt; bell&#7;'))}`,
        {
          // oxlint-disable-next-line no-script-url -- what the converter must drop
          'word/_rels/document.xml.rels': rels([
            'rId9',
            'hyperlink',
            'javascript:alert(1)',
            'External',
          ]),
        },
      ),
    );
    const [page = ''] = (await convert(source)).pages;
    expect(page).toContain('&lt;script&gt;alert(1)&lt;/script&gt; bell');
    expect(page).toContain('click');
    expect(page).not.toMatch(/javascript:|<script|<a /u);
  });

  it('reads heading styles through their parents, whatever they are called', async () => {
    const style = (id: string, inner: string): string =>
      `<w:style w:type="paragraph" w:styleId="${id}">${inner}</w:style>`;
    const source = await zipOf(
      docx(
        paragraph(run('Eins'), '<w:pStyle w:val="Mine"/>') +
          paragraph(run('Text')) +
          paragraph(run('Zwei'), '<w:pStyle w:val="berschrift1"/>') +
          paragraph(run('Mehr')),
        {
          'word/_rels/document.xml.rels': rels(['rId1', 'styles', 'styles.xml']),
          'word/styles.xml': `<w:styles xmlns:w="${W}">${style('berschrift1', '<w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr>')}${style('Mine', '<w:name w:val="Mine"/><w:basedOn w:val="berschrift1"/>')}</w:styles>`,
        },
      ),
    );
    const made = await convert(source);
    expect(made.pages).toHaveLength(2);
    expect(made.pages[1]).toContain('Zwei</h1>');
  });

  it('refuses an empty document, a broken file, a plan and a limit', async () => {
    const empty = await convert(await zipOf(docx(paragraph(''))));
    expect(empty.result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
      errorParams: { reason: EditReason.EMPTY },
    });
    const broken = await convert(Buffer.from('PK not a zip'));
    expect(broken.result).toMatchObject({ ok: false, errorCode: FileErrorCode.SOURCE_CORRUPT });
    const source = await zipOf(docx(paragraph(run('Hello'))));
    const planned = await convert(source, {
      ops: [{ type: FileOpType.METADATA, keep: false }],
    });
    expect(planned.result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_FORMAT,
    });
    const { job, dispose } = await testJob({
      engine: FileEngineId.OFFICE_EDIT,
      inputs: [],
      outputFormat: FileFormat.EPUB,
    });
    await dispose();
    const small = await convert(source, { limits: { ...job.limits, maxOutputBytes: 100 } });
    expect(small.result).toMatchObject({ ok: false, errorCode: FileErrorCode.LIMIT_EXCEEDED });
  });

  it('is offered for Word files only', () => {
    expect(officeEditEngine.supports(FileFormat.DOCX, null, FileFormat.EPUB)).toBe(true);
    expect(officeEditEngine.supports(FileFormat.XLSX, null, FileFormat.EPUB)).toBe(false);
    expect(officeEditEngine.supports(FileFormat.JSON, null, FileFormat.EPUB)).toBe(false);
    expect(
      officeEditEngine.supports(
        FileFormat.DOCX,
        { type: FileOpType.METADATA, keep: false },
        FileFormat.EPUB,
      ),
    ).toBe(false);
  });
});
