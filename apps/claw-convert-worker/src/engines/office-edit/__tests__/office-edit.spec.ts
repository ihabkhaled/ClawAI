import { crc32 } from 'node:zlib';

import { FileErrorCode, FileFormat, FileOpType } from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { rawZip } from '../../archive/__tests__/fixtures';
import { EditOpKind, EditReason } from '../enums/office-edit.enum';
import { officeEditTranslations } from '../office-edit-translations';
import { officeEditEngine } from '../office-edit.engine';
import { docx, edit, pptx, rels, run, wordsOf, xlsx, zipOf } from './office.fixture';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function apply(options: Parameters<typeof edit>[0]): ReturnType<typeof edit> {
  const outcome = await edit(options);
  disposers.push(outcome.dispose);
  return outcome;
}

const text = (parts: Map<string, Buffer>, name: string): string =>
  parts.get(name)?.toString('utf8') ?? '';

const replace = (find: string, to: string, extra: object = {}): object => ({
  kind: EditOpKind.REPLACE_TEXT,
  find,
  replace: to,
  ...extra,
});

const failure = (errorCode: FileErrorCode, reason?: EditReason): object => ({
  ok: false,
  errorCode,
  ...(reason && { errorParams: expect.objectContaining({ reason }) }),
});

const paragraphs = (...items: string[]): string =>
  items.map((item) => `<w:p>${run(item)}</w:p>`).join('');

describe('word documents', () => {
  it('replaces a name split across runs, in the body and header, leaving other parts alone', async () => {
    const styles = '<styles keep="me"/>';
    const source = await zipOf(
      docx(`<w:p>${run('عقد شركة ال')}${run('نور', true)}${run(' للتجارة')}</w:p>`, {
        'word/header1.xml':
          '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>النور</w:t></w:r></w:p></w:hdr>',
        'word/styles.xml': styles,
      }),
    );
    const { result, parts } = await apply({
      format: FileFormat.DOCX,
      content: source,
      operations: [replace('النور', 'الأمل')],
    });
    expect(result).toMatchObject({ ok: true, outputs: [{ format: FileFormat.DOCX }] });
    expect(wordsOf(text(parts, 'word/document.xml'))).toContain('عقد شركة الأمل للتجارة');
    expect(text(parts, 'word/header1.xml')).toContain('الأمل');
    expect(text(parts, 'word/styles.xml')).toBe(styles);
  });

  it('treats the search text as text, not a pattern, and honours whole word', async () => {
    const source = await zipOf(docx(paragraphs('a.b axb (x) cat concat')));
    const { parts } = await apply({
      format: FileFormat.DOCX,
      content: source,
      operations: [replace('a.b', '$&<z>'), replace('cat', 'dog', { wholeWord: true })],
    });
    expect(text(parts, 'word/document.xml')).toContain('$&amp;&lt;z&gt; axb (x) dog concat');
  });

  it('sets, inserts, deletes paragraphs and adds a table row', async () => {
    const cell = (value: string): string => `<w:tc><w:p>${run(value)}</w:p></w:tc>`;
    const source = await zipOf(
      docx(
        `${paragraphs('Title', 'Clause two', 'Clause three')}<w:tbl><w:tr>${cell('Nov')}${cell('10')}</w:tr></w:tbl>`,
      ),
    );
    const { parts } = await apply({
      format: FileFormat.DOCX,
      content: source,
      operations: [
        { kind: EditOpKind.SET_PARAGRAPH, anchor: 'Title', text: 'New title' },
        { kind: EditOpKind.INSERT_AFTER, anchor: 'Clause two', text: 'Clause 2b' },
        { kind: EditOpKind.DELETE_PARAGRAPH, anchor: 'Clause three' },
        { kind: EditOpKind.APPEND_TABLE_ROW, table: 1, cells: ['Dec', '12'] },
      ],
    });
    const plain = text(parts, 'word/document.xml').replaceAll('</w:p>', '|');
    expect(wordsOf(plain)).toBe('New title|Clause two|Clause 2b|Nov|10|Dec|12|');
  });

  it.each([
    ['nothing matches', [replace('Ahmet', 'Mehmet')], EditReason.TARGET_NOT_FOUND],
    [
      'two paragraphs match',
      [{ kind: EditOpKind.DELETE_PARAGRAPH, anchor: 'Clause' }],
      EditReason.TARGET_AMBIGUOUS,
    ],
    [
      'one of several ops fails',
      [replace('Clause one', 'x'), replace('missing', 'y')],
      EditReason.TARGET_NOT_FOUND,
    ],
  ])('makes no file when %s', async (_name, operations, reason) => {
    const source = await zipOf(docx(paragraphs('Clause one', 'Clause two')));
    const { result } = await apply({ format: FileFormat.DOCX, content: source, operations });
    expect(result).toMatchObject(failure(FileErrorCode.CONVERSION_FAILED, reason));
  });

  describe('a paragraph that also holds a text box or a picture', () => {
    const box =
      '<w:drawing><w:txbxContent><w:p><w:r><w:t>Side note 555-1234</w:t></w:r></w:p></w:txbxContent></w:drawing>';
    const change = async (body: string, operation: object): Promise<string> => {
      const { result, parts } = await apply({
        format: FileFormat.DOCX,
        content: await zipOf(docx(body)),
        operations: [operation],
      });
      expect(result.ok).toBe(true);
      return text(parts, 'word/document.xml').replace(/^.*<w:body>/u, '');
    };
    const set = { kind: EditOpKind.SET_PARAGRAPH, anchor: 'Intro', text: 'New intro' };
    const fresh = '<w:r><w:t>New intro</w:t></w:r>';

    it.each([
      ['in its own run', `<w:p>${run('Intro')}<w:r>${box}</w:r></w:p>`, `${fresh}<w:r>${box}`],
      [
        'in the run of the text',
        `<w:p><w:r><w:t>Intro</w:t>${box}</w:r></w:p>`,
        `${fresh}<w:r>${box}`,
      ],
      [
        'as a picture beside the text',
        '<w:p><w:r><w:t>Intro</w:t><w:drawing id="pic"/></w:r></w:p>',
        `${fresh}<w:r><w:drawing id="pic"/>`,
      ],
    ])('keeps it %s when the text is set', async (_name, body, expected) => {
      expect(await change(body, set)).toContain(expected);
    });

    it('puts new text where the old text was, outside a link', async () => {
      const body = `<w:p><w:hyperlink>${run('Intro')}</w:hyperlink><w:r><w:br w:type="page"/></w:r></w:p>`;
      expect(await change(body, set)).toMatch(
        /^<w:p><w:r>.*New intro.*<w:hyperlink\/>.*w:type="page"/u,
      );
    });

    it('does not copy it into a new paragraph or table row', async () => {
      const inserted = await change(`<w:p><w:r><w:t>Intro</w:t>${box}</w:r></w:p>`, {
        ...set,
        kind: EditOpKind.INSERT_AFTER,
      });
      expect(inserted.match(/Side note/gu)).toHaveLength(1);
      const row = `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Nov</w:t>${box}</w:r></w:p></w:tc></w:tr></w:tbl>`;
      const added = await change(row, {
        kind: EditOpKind.APPEND_TABLE_ROW,
        table: 1,
        cells: ['Dec'],
      });
      expect(added.match(/Side note/gu)).toHaveLength(1);
      expect(added).toContain('Dec');
    });
  });

  it('removes identity metadata when asked', async () => {
    const source = await zipOf(
      docx(paragraphs('x'), {
        'docProps/core.xml':
          '<cp xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Sara</dc:creator><dc:title>T</dc:title></cp>',
      }),
    );
    const { result, parts } = await apply({
      format: FileFormat.DOCX,
      content: source,
      ops: [{ type: FileOpType.METADATA, keep: false }],
    });
    expect(result).toMatchObject({ ok: true, lossNotes: ['metadata'] });
    expect(text(parts, 'docProps/core.xml')).not.toContain('Sara');
    expect(text(parts, 'docProps/core.xml')).toContain('T</dc:title>');
  });
});

describe('spreadsheets', () => {
  const rows =
    '<row r="1"><c r="A1" t="inlineStr" s="3"><is><t>Name</t></is></c></row><row r="2"><c r="A2" s="4"><v>5</v></c></row>';

  it('writes values, a safe formula and frozen panes, and drops the stale calc chain', async () => {
    const { parts, result } = await apply({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(rows)),
      operations: [
        { kind: EditOpKind.SET_CELL, cell: 'B2', value: '=cmd|calc' },
        { kind: EditOpKind.SET_CELL, cell: 'A3', formula: '=SUM(A2:A2)*1.15' },
        { kind: EditOpKind.FREEZE_PANES, rows: 1, columns: 1 },
      ],
    });
    expect(result.ok).toBe(true);
    const sheet = text(parts, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="B2" t="inlineStr"><is><t>=cmd|calc</t></is></c>');
    expect(sheet).toContain('<f>SUM(A2:A2)*1.15</f>');
    expect(sheet).toContain('topLeftCell="B2"');
    expect(sheet).toContain('s="4"');
    expect(parts.has('xl/calcChain.xml')).toBe(false);
    expect(text(parts, '[Content_Types].xml')).not.toContain('calcChain');
    expect(text(parts, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"');
  });

  it('appends rows in the style of the last row', async () => {
    const { parts } = await apply({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(rows)),
      operations: [{ kind: EditOpKind.APPEND_ROWS, sheet: 'sales', rows: [[4200, 'Cairo']] }],
    });
    const sheet = text(parts, 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="A3" s="4"><v>4200</v></c>');
    expect(sheet).toContain('<c r="B3" t="inlineStr">');
  });

  const TABLE_NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const withTable = (attributes: string): Record<string, string> => ({
    'xl/worksheets/_rels/sheet1.xml.rels': rels(['rId1', 'table', '../tables/table1.xml']),
    'xl/tables/table1.xml': `<table ${TABLE_NS} id="1" ${attributes}><tableColumns count="2"><tableColumn id="1" name="Name"/><tableColumn id="2" name="Amt"/></tableColumns></table>`,
  });
  const setCell = async (cell: string, extra: Record<string, string>): Promise<unknown> => {
    const { result } = await apply({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(rows, extra)),
      operations: [{ kind: EditOpKind.SET_CELL, cell, value: 'Client' }],
    });
    return result;
  };

  it.each([
    ['a header cell', 'A1', 'ref="A1:B9"'],
    ['a header with fixed marks', 'B1', 'ref="$A$1:$B$9" headerRowCount="1"'],
    ['a totals cell', 'B9', 'ref="A1:B9" totalsRowCount="1"'],
  ])('will not overwrite %s of a table', async (_name, cell, attributes) => {
    expect(await setCell(cell, withTable(attributes))).toMatchObject(
      failure(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE),
    );
  });

  it.each([
    ['its data', 'A2', 'ref="A1:B9"'],
    ['a cell beside it', 'C1', 'ref="A1:B9"'],
    ['the top row of a table without a header', 'A1', 'ref="A1:B9" headerRowCount="0"'],
  ])('still writes to %s', async (_name, cell, attributes) => {
    expect(await setCell(cell, withTable(attributes))).toMatchObject({ ok: true });
  });

  describe('rows other parts of the workbook count on', () => {
    const NS =
      'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const append = async (extra: Record<string, string>, name = 'Data'): Promise<unknown> => {
      const names = extra['names'] ?? '';
      const { result } = await apply({
        format: FileFormat.XLSX,
        content: await zipOf(
          xlsx(rows, {
            'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/><sheet name="Summary" sheetId="2" r:id="rId3"/></sheets>${names}</workbook>`,
            'xl/_rels/workbook.xml.rels': rels(
              ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
              ['rId2', 'calcChain', 'calcChain.xml'],
              ['rId3', 'worksheet', 'worksheets/sheet2.xml'],
            ),
            ...Object.fromEntries(Object.entries(extra).filter(([key]) => key !== 'names')),
          }),
        ),
        operations: [{ kind: EditOpKind.APPEND_ROWS, sheet: name, rows: [['y', 5]] }],
      });
      return result;
    };
    const summary = (formula: string): Record<string, string> => ({
      'xl/worksheets/sheet2.xml': `<worksheet ${NS}><sheetData><row r="1"><c r="A1"><f>${formula}</f></c></row></sheetData></worksheet>`,
    });
    const refused = failure(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);

    it.each([
      ['a total on another sheet', summary('SUM(Data!B2:B2)'), 'Data'],
      ['fixed marks', summary('SUM(data!$B$1:$B$2)'), 'Data'],
      ['a quoted sheet name', summary("SUM('Bob''s data'!B2:B2)"), "Bob's data"],
      ['a non-latin sheet name', summary('SUM(بيانات!B2:B2)'), 'بيانات'],
      ['a run of sheets', summary('SUM(Data:Summary!B2:B2)'), 'Data'],
      [
        'a defined name',
        {
          names:
            '<definedNames><definedName name="Amt">Data!$B$2:$B$2</definedName></definedNames>',
        },
        'Data',
      ],
      [
        'a chart',
        { 'xl/charts/chart1.xml': '<c:c xmlns:c="urn:c"><c:f>Data!$B$2:$B$2</c:f></c:c>' },
        'Data',
      ],
      [
        'a pivot table',
        {
          'xl/pivotCache/pivotCacheDefinition1.xml': `<p ${NS}><cacheSource type="worksheet"><worksheetSource ref="A1:B2" sheet="Data"/></cacheSource></p>`,
        },
        'Data',
      ],
    ])('refuses when %s would miss them', async (_name, extra, sheet) => {
      expect(await append(extra, sheet)).toMatchObject(refused);
    });

    it.each([
      ['takes the whole column', 'SUM(Data!B:B)'],
      ['already reaches further', 'SUM(Data!B2:B500)'],
      ['stops above the last row', 'SUM(Data!A1:B1)'],
      ['is about one cell', 'Data!B2*2'],
      ['is about another sheet', 'SUM(Other!B2:B2)'],
    ])('appends when a formula %s', async (_name, formula) => {
      expect(await append(summary(formula))).toMatchObject({ ok: true });
    });

    it('does not hang on a formula no program would write', async () => {
      const started = cpuMs();
      expect(await append(summary(`${'a'.repeat(400_000)}:1`))).toMatchObject(refused);
      expect(cpuMs() - started).toBeLessThan(5000);
    });
  });

  it('will not append under a total that would not cover the new row', async () => {
    const total = `${rows}<row r="3"><c r="A3"><f>SUM(A2:A2)</f></c></row>`;
    const { result } = await apply({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(total)),
      operations: [{ kind: EditOpKind.APPEND_ROWS, rows: [[1]] }],
    });
    expect(result).toMatchObject(
      failure(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE),
    );
  });

  const setFormula = async (formula: string): Promise<unknown> => {
    const { result } = await apply({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(rows)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'C1', formula }],
    });
    return result;
  };

  it.each([
    '=SUM(B1:B2',
    '=SUM(,,',
    '=A1+',
    '=1 2',
    '=)A1(',
    '=()',
    '=A1 B1',
    '=*2',
    '=A1:',
    '=1:2',
    '=A1:B1:C1',
    '=1..2',
    '=SUM(A1))',
    '=(A1,B1)',
    '=IF()',
    '=IF(A1)',
    '=ROUND(A1)',
    '=TODAY(1)',
    '=ABS(A1,B1)',
    '=A0',
    '=ZZZ1',
    '=A9999999',
    '=<>',
    '=5%5',
    '=',
  ])('refuses the unfinished formula %s', async (formula) => {
    expect(await setFormula(formula)).toMatchObject({ ok: false });
  });

  it.each([
    '=SUM(B1:B2)',
    'A1+B1',
    '= ( A1 + 2.5 ) * -B$2 / $C3 ^ 2',
    '=IF(A1>=10,"yes, ""ok"" (",IF(A1<>B1,,FALSE))',
    '=--A1',
    '=50%*A1',
    '=1.5E3&"x"',
    '=TODAY()',
    '=ROUND(SUMIFS(B2:B9,A2:A9,"<>x"),2)',
    '=VLOOKUP(A2,$D$1:$E$9,2,FALSE)',
    '=sum(A1:A2)',
  ])('accepts the formula %s', async (formula) => {
    expect(await setFormula(formula)).toMatchObject({ ok: true });
  });

  it.each([
    'HYPERLINK("http://evil","x")',
    'WEBSERVICE("http://evil")',
    "cmd|'/c calc'!A1",
    'Other!A1',
    '[1]Sheet1!A1',
    'INDIRECT("A1")',
    'SUM(A1);EXEC(1)',
  ])('refuses the formula %s', async (formula) => {
    const { result } = await apply({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(rows)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'C1', formula }],
    });
    expect(result).toMatchObject(failure(FileErrorCode.REFUSED_UNSAFE, EditReason.UNSAFE_FORMULA));
  });
});

describe('presentations', () => {
  const deck = (): Promise<Buffer> => zipOf(pptx(['Intro', 'Numbers', 'Roadmap', 'Summary']));

  it('changes the title of one slide only', async () => {
    const { parts } = await apply({
      format: FileFormat.PPTX,
      content: await zipOf(pptx(['Q3', 'Q3'])),
      operations: [replace('Q3', 'Q4 Roadmap', { slide: 2 })],
    });
    expect(text(parts, 'ppt/slides/slide1.xml')).toContain('>Q3<');
    expect(text(parts, 'ppt/slides/slide2.xml')).toContain('<a:rPr b="1"/><a:t>Q4 Roadmap');
  });

  it('deletes a slide and its content really leaves the file', async () => {
    const { parts } = await apply({
      format: FileFormat.PPTX,
      content: await deck(),
      ops: [{ type: FileOpType.PAGES, ranges: [{ from: 2, to: 2 }], drop: true }],
    });
    expect(parts.has('ppt/slides/slide2.xml')).toBe(false);
    expect(text(parts, '[Content_Types].xml')).not.toContain('slide2.xml');
    expect(text(parts, 'ppt/presentation.xml').match(/<p:sldId /gu)).toHaveLength(3);
  });

  it('leaves neither title nor picture of a removed slide anywhere', async () => {
    const parts = pptx(['Layoffs plan', 'Roadmap']);
    const NS = 'http://schemas.openxmlformats.org';
    const content = await zipOf({
      ...parts,
      '_rels/.rels': rels(
        ['rId1', 'officeDocument', 'ppt/presentation.xml'],
        ['rId2', 'metadata/thumbnail', 'docProps/thumbnail.jpeg'],
        ['rId3', 'extended-properties', 'docProps/app.xml'],
        ['rId4', 'metadata/core-properties', 'docProps/core.xml'],
      ),
      'docProps/thumbnail.jpeg': 'PICTURE',
      'docProps/app.xml': `<Properties xmlns="${NS}/officeDocument/2006/extended-properties" xmlns:vt="${NS}/officeDocument/2006/docPropsVTypes"><Slides>2</Slides><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Slide Titles</vt:lpstr></vt:variant><vt:variant><vt:i4>2</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="2" baseType="lpstr"><vt:lpstr>Layoffs plan</vt:lpstr><vt:lpstr>Roadmap</vt:lpstr></vt:vector></TitlesOfParts><Company>Acme</Company></Properties>`,
      'docProps/core.xml': `<cp:coreProperties xmlns:cp="${NS}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Layoffs plan</dc:title><dc:creator>Sara</dc:creator></cp:coreProperties>`,
      'ppt/presentation.xml': (parts['ppt/presentation.xml'] ?? '').replace(
        '</p:presentation>',
        '<p:extLst><p:ext><p14:sectionLst xmlns:p14="urn:p14"><p14:section name="Layoffs section"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section><p14:section name="Rest"><p14:sldIdLst><p14:sldId id="257"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>',
      ),
      'ppt/_rels/presentation.xml.rels': (parts['ppt/_rels/presentation.xml.rels'] ?? '').replace(
        '</Relationships>',
        `<Relationship Id="rId9" Type="${NS}/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/></Relationships>`,
      ),
      'ppt/viewProps.xml':
        '<p:viewPr xmlns:p="urn:p" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:outlineViewPr><p:sldLst><p:sld r:id="rId1"/><p:sld r:id="rId2"/></p:sldLst></p:outlineViewPr></p:viewPr>',
      'ppt/_rels/viewProps.xml.rels': rels(
        ['rId1', 'slide', 'slides/slide1.xml'],
        ['rId2', 'slide', 'slides/slide2.xml'],
      ),
    });
    const { result, parts: left } = await apply({
      format: FileFormat.PPTX,
      content,
      ops: [{ type: FileOpType.PAGES, ranges: [{ from: 1, to: 1 }], drop: true }],
    });
    expect(result.ok).toBe(true);
    const all = [...left].map(([name, bytes]) => `${name}\n${bytes.toString('utf8')}`).join('\n');
    expect(all).not.toMatch(/Layoffs|thumbnail|PICTURE/u);
    expect(left.has('ppt/slides/slide1.xml')).toBe(false);
    expect(text(left, 'ppt/viewProps.xml').match(/<p:sld /gu)).toHaveLength(1);
    expect(text(left, 'docProps/app.xml')).toContain('Acme');
    expect(text(left, 'docProps/core.xml')).toContain('Sara');
    expect(text(left, 'ppt/presentation.xml')).toContain('name="Rest"');
  });

  it('keeps a document title that is not the title of a removed slide', async () => {
    const core =
      '<c xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Board deck</dc:title></c>';
    const { parts } = await apply({
      format: FileFormat.PPTX,
      content: await zipOf({
        ...pptx(['Layoffs', 'Roadmap']),
        '_rels/.rels': rels(
          ['rId1', 'officeDocument', 'ppt/presentation.xml'],
          ['rId4', 'metadata/core-properties', 'docProps/core.xml'],
        ),
        'docProps/core.xml': core,
      }),
      ops: [{ type: FileOpType.PAGES, ranges: [{ from: 1, to: 1 }], drop: true }],
    });
    expect(text(parts, 'docProps/core.xml')).toContain('Board deck');
  });

  it('moves the summary to the start', async () => {
    const { parts } = await apply({
      format: FileFormat.PPTX,
      content: await deck(),
      ops: [{ type: FileOpType.REORDER, order: [4, 1, 2, 3] }],
    });
    expect(text(parts, 'ppt/presentation.xml')).toMatch(/<p:sldIdLst><p:sldId id="259"/u);
  });

  it.each([
    { type: FileOpType.REORDER, order: [1, 1, 2, 3] },
    { type: FileOpType.PAGES, ranges: [{ from: 1, to: 9 }], drop: true },
    { type: FileOpType.PAGES, ranges: [{ from: 1, to: 4 }], drop: true },
  ] as const)('refuses the impossible arrangement %j', async (op) => {
    const { result } = await apply({
      format: FileFormat.PPTX,
      content: await deck(),
      ops: [{ ...op } as never],
    });
    expect(result).toMatchObject(
      failure(FileErrorCode.CONVERSION_FAILED, EditReason.TARGET_NOT_FOUND),
    );
  });
});

describe('hostile files', () => {
  const body = paragraphs('x');
  const go = [replace('x', 'y')];

  it.each([
    ['a macro project', docx(body, { 'word/vbaProject.bin': 'MZ' })],
    ['an OLE object', docx(body, { 'word/embeddings/oleObject1.bin': 'x' })],
    [
      'a DDE field split over runs',
      docx(
        `${body}<w:p><w:r><w:instrText>DD</w:instrText></w:r><w:r><w:instrText>EAUTO cmd</w:instrText></w:r></w:p>`,
      ),
    ],
  ])('refuses %s', async (_name, parts) => {
    const { result } = await apply({
      format: FileFormat.DOCX,
      content: await zipOf(parts),
      operations: go,
    });
    expect(result).toMatchObject(
      failure(FileErrorCode.REFUSED_UNSAFE, EditReason.MACRO_OR_ACTIVE_CONTENT),
    );
  });

  it('refuses a part whose bytes changed after it was saved', async () => {
    const parts = Object.entries(docx(paragraphs('pay 1000 to bob')));
    const content = rawZip(
      parts.map(([name, original]) => ({
        name,
        content: original.replace('pay 1000', 'pay 9000'),
        crc: crc32(original),
      })),
    );
    const { result } = await apply({
      format: FileFormat.DOCX,
      content,
      operations: [replace('bob', 'ann')],
    });
    expect(result).toMatchObject(failure(FileErrorCode.SOURCE_CORRUPT, EditReason.UNREADABLE));
  });

  it('refuses a remote template, a signature, a doctype and a wrong or broken container', async () => {
    const cases: [Buffer, FileErrorCode][] = [
      [
        await zipOf(
          docx(body, {
            'word/_rels/settings.xml.rels': rels([
              'rId1',
              'attachedTemplate',
              'http://evil/t.dotm',
              'External',
            ]),
          }),
        ),
        FileErrorCode.REFUSED_UNSAFE,
      ],
      [
        await zipOf(docx(body, { '_xmlsignatures/sig1.xml': '<s/>' })),
        FileErrorCode.PROTECTED_CONTENT,
      ],
      [
        await zipOf(
          docx(body, { 'word/document.xml': '<!DOCTYPE a [<!ENTITY b "x">]><a>&b;</a>' }),
        ),
        FileErrorCode.SOURCE_CORRUPT,
      ],
      [await zipOf(xlsx('')), FileErrorCode.SOURCE_CORRUPT],
      [Buffer.from('not a zip at all'), FileErrorCode.SOURCE_CORRUPT],
      [(await zipOf(docx(body))).subarray(0, 200), FileErrorCode.SOURCE_CORRUPT],
      [Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), FileErrorCode.PASSWORD_REQUIRED],
    ];
    for (const [content, errorCode] of cases) {
      const { result } = await apply({ format: FileFormat.DOCX, content, operations: go });
      expect(result).toMatchObject(failure(errorCode));
    }
  });

  it('stops a zip bomb at the inflated limit and too many entries', async () => {
    const bomb = await zipOf(docx(body, { 'word/media/big.bin': 'a'.repeat(220_000_000) }));
    const first = await apply({ format: FileFormat.DOCX, content: bomb, operations: go });
    expect(first.result).toMatchObject({ errorParams: { limit: 'inflatedBytes' } });
    const many = Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`m/${String(i)}`, '']));
    const second = await apply({
      format: FileFormat.DOCX,
      content: await zipOf(docx(body, many)),
      operations: go,
    });
    expect(second.result).toMatchObject({ errorParams: { limit: 'entries' } });
  });

  it.each([
    'not json',
    '{"operations":[]}',
    '{"operations":[{"kind":"run_macro"}]}',
    '{"operations":[{"kind":"replace_text","find":"","replace":"y"}]}',
    '{"operations":[{"kind":"replace_text","find":"x","replace":"\\u0001"}]}',
  ])('refuses the bad plan %s', async (plan) => {
    const { result } = await apply({
      format: FileFormat.DOCX,
      content: await zipOf(docx(body)),
      plan,
    });
    expect(result).toMatchObject(failure(FileErrorCode.CONVERSION_FAILED, EditReason.BAD_PLAN));
  });

  it('makes nothing when there is nothing to do', async () => {
    const { result } = await apply({ format: FileFormat.DOCX, content: await zipOf(docx(body)) });
    expect(result).toMatchObject(
      failure(FileErrorCode.CONVERSION_FAILED, EditReason.NOTHING_TO_CHANGE),
    );
  });
});

describe('engine contract', () => {
  it('takes only same-format Office edits', () => {
    expect(officeEditEngine.supports(FileFormat.DOCX, null, FileFormat.DOCX)).toBe(true);
    expect(officeEditEngine.supports(FileFormat.JSON, null, FileFormat.XLSX)).toBe(true);
    expect(officeEditEngine.supports(FileFormat.DOCX, null, FileFormat.PDF)).toBe(false);
    expect(officeEditEngine.supports(FileFormat.ODT, null, FileFormat.DOCX)).toBe(false);
  });

  it('has every reason in all 13 locales', () => {
    const locales = Object.values(officeEditTranslations);
    expect(locales).toHaveLength(13);
    for (const messages of locales) {
      expect(Object.keys(messages).sort()).toEqual(Object.values(EditReason).sort());
    }
  });
});
