/* oxlint-disable security/detect-non-literal-fs-filename -- the engine's own outputs */
import { readFile } from 'node:fs/promises';

import {
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileJobLimits,
  type FileJobResult,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { afterEach, describe, expect, it } from 'vitest';

import { testJob } from '../../../core/testing/job.fixture';
import { docx, rels, run, xlsx, zipOf } from '../../office-edit/__tests__/office.fixture';
import { readPackage } from '../../office-edit/utilities/package.utility';
import { createMailMergeEngine, mailMergeTranslations } from '../index';
import { MailMergeReason } from '../mail-merge.enum';
import type { MailMergeValues } from '../mail-merge.types';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

const MERGE: FileOp = { type: FileOpType.MAIL_MERGE };
const COMBINE: FileOp = { type: FileOpType.MERGE };
const PEOPLE = 'Name,City\nAli,Cairo\nليلى,دبي\n';

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function merge(options: {
  template: Buffer | string;
  format?: FileFormat;
  table?: Buffer | string;
  tableFormat?: FileFormat;
  output?: FileFormat;
  ops?: readonly FileOp[];
  settings?: Partial<MailMergeValues>;
  limits?: Partial<FileJobLimits>;
  swap?: boolean;
}): Promise<FileJobResult> {
  const format = options.format ?? FileFormat.TXT;
  const inputs = [
    { format, content: options.template },
    { format: options.tableFormat ?? FileFormat.CSV, content: options.table ?? PEOPLE },
  ];
  const { job, dispose } = await testJob({
    engine: FileEngineId.MAIL_MERGE,
    inputs: options.swap ? [...inputs].reverse() : inputs,
    outputFormat: options.output ?? format,
    ops: options.ops ?? [MERGE],
  });
  disposers.push(dispose);
  return createMailMergeEngine(options.settings).run({
    ...job,
    limits: { ...job.limits, ...options.limits },
  });
}

async function texts(result: FileJobResult): Promise<string[]> {
  if (!result.ok) {
    throw new Error(`${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  return Promise.all(result.outputs.map((output) => readFile(output.path, 'utf8')));
}

async function documentXml(result: FileJobResult, at = 0): Promise<string> {
  if (!result.ok) {
    throw new Error(`${result.errorCode} ${JSON.stringify(result.errorParams)}`);
  }
  const bytes = await readFile(result.outputs[at]?.path ?? '');
  const parts = await readPackage(bytes, { maxEntries: 100, maxInflatedBytes: 10_000_000 });
  return parts.get('word/document.xml')?.toString('utf8') ?? '';
}

const paragraph = (...runs: string[]): string => `<w:p>${runs.join('')}</w:p>`;

it('counts a placeholder of a Word template every time it stands there', async () => {
  // Five megabytes of `{{Name}}` and one long name would be a document of gigabytes.
  const result = await merge({
    format: FileFormat.DOCX,
    template: await zipOf(docx(paragraph(run('{{Name}} '.repeat(501))))),
  });
  expect(result).toMatchObject({
    ok: false,
    errorCode: FileErrorCode.LIMIT_EXCEEDED,
    errorParams: { limit: 'placeholders', got: 501, max: 500 },
  });
});

describe('mail merge of text templates', () => {
  it('writes one document per row with a named file', async () => {
    const result = await merge({ template: 'Dear {{ name }} of {{CITY}}' });

    expect(await texts(result)).toEqual(['Dear Ali of Cairo', 'Dear ليلى of دبي']);
    expect(result.ok && result.outputs.map((output) => output.suggestedName)).toEqual([
      '1-Ali.txt',
      '2-ليلى.txt',
    ]);
  });

  it('combines into one document, with the table attached first', async () => {
    const result = await merge({ template: 'Hi {{Name}}', ops: [MERGE, COMBINE], swap: true });

    expect(await texts(result)).toEqual(['Hi Ali\n\f\nHi ليلى']);
  });

  it('never reads a value as a placeholder', async () => {
    const result = await merge({
      template: '{{Name}} {{City}}',
      table: 'Name,City\n{{City}},X\n',
    });

    expect(await texts(result)).toEqual(['{{City}} X']);
  });

  it('escapes values in HTML and keeps one head when combined', async () => {
    const result = await merge({
      format: FileFormat.HTML,
      template: '<html><head><title>t</title></head><body><p>{{Name}}</p></body></html>',
      table: 'Name\n<script>x</script>\nB\n',
      ops: [MERGE, COMBINE],
    });

    const [html] = await texts(result);
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(html?.match(/<head>/gu)).toHaveLength(1);
  });

  it.each([
    '<a href="{{Name}}">x</a>',
    '<script>var a = "{{Name}}";</script>',
    '<style>a{} b > i {{Name}}</style>',
    '<a title="a > b" href="{{Name}}">x</a>',
    '<img alt="1>0" src=x {{Name}}>',
    "<img alt='a \" > b' src=x {{Name}}>",
    '<a title = "a > b" href="«Name»">x</a>',
    '<a title=it\'s><a title="x\'>" href="{{Name}}">x</a>',
    '<title>a <b {{Name}}</title>',
    '<a title="x"href="{{Name}}">x</a>',
    '<SCRIPT data-a="x>y">var a = 1 > 0; {{Name}}</SCRIPT >',
    '<!-- a > b {{Name}} -->',
    '<p title="never closed> {{Name}}',
    '<iframe srcdoc="<p>">{{Name}}</iframe>',
  ])('refuses a field inside markup: %s', async (template) => {
    const result = await merge({ format: FileFormat.HTML, template });

    expect(result).toMatchObject({
      ok: false,
      errorParams: { reason: MailMergeReason.PLACEHOLDER_IN_MARKUP },
    });
  });

  it.each([
    "<p title=it's>{{Name}}</p>",
    '<p title="a > b">{{Name}}</p>',
    '<br/>{{Name}}<br />',
    '<!-- a > "b --><p>{{Name}}</p>',
    '<!DOCTYPE html><p>1 < 2 {{Name}}</p>',
    '<script>if (a < b) { c("</p>"); }</script><p>{{Name}}</p>',
    '<title>{{Name}}</title>',
    '<a =">" title="> {{Name}}">x</a>',
  ])('fills a field in visible text: %s', async (template) => {
    const [html] = await texts(
      await merge({ format: FileFormat.HTML, template, table: 'Name\nonerror=alert(1)\n' }),
    );

    expect(html).toBe(template.replace('{{Name}}', 'onerror=alert(1)'));
  });

  it('keeps the body tag whole when it holds a quoted ">"', async () => {
    const [html] = await texts(
      await merge({
        format: FileFormat.HTML,
        template: '<html><body title="a > b"><p>{{Name}}</p></body></html>',
        ops: [MERGE, COMBINE],
      }),
    );

    expect(html?.match(/<body title="a > b"><p>Ali/gu)).toHaveLength(1);
    expect(html?.match(/a > b/gu)).toHaveLength(1);
  });

  it('checks a template full of unclosed tags quickly', async () => {
    const template = `{{Name}}${'<a b="'.repeat(20_000)}${'<!--'.repeat(20_000)}${' <a'.repeat(20_000)}`;
    const started = cpuMs();
    await merge({ format: FileFormat.HTML, template });
    expect(cpuMs() - started).toBeLessThan(2_000);
  });

  it('lists a row with an empty value and delivers the rest', async () => {
    const result = await merge({ template: '{{Name}} {{City}}', table: 'Name,City\nA,\nB,C\n' });

    expect(await texts(result)).toEqual(['B C']);
    expect(result.ok && result.missed).toEqual([
      {
        inputIndex: 1,
        errorCode: FileErrorCode.CONVERSION_FAILED,
        errorParams: { row: 1, field: 'City', reason: MailMergeReason.EMPTY_VALUE },
      },
    ]);
  });

  it('fails a combined document rather than leave a row out', async () => {
    const result = await merge({
      template: '{{City}}',
      table: 'Name,City\nA,\nB,C\n',
      ops: [MERGE, COMBINE],
    });

    expect(result).toMatchObject({ ok: false, errorParams: { row: 1, missedRows: 1 } });
  });

  it('names unknown fields and never writes a half-filled file', async () => {
    const result = await merge({ template: '{{Name}} {{Salary}}' });

    expect(result).toMatchObject({
      ok: false,
      errorParams: { reason: MailMergeReason.UNKNOWN_FIELD, fields: 'Salary' },
    });
  });

  it('leaves quotation marks alone when they are not a column', async () => {
    const result = await merge({
      format: FileFormat.MD,
      template: '«bonjour» «Name»',
      table: 'Name\nA\n',
    });

    expect(await texts(result)).toEqual(['«bonjour» A']);
  });

  it.each([
    ['no fields here', PEOPLE, MailMergeReason.NO_PLACEHOLDERS],
    ['{{Name', PEOPLE, MailMergeReason.BROKEN_PLACEHOLDER],
    ['{{Name}}', 'Name\n', MailMergeReason.NO_ROWS],
  ])('refuses %s honestly', async (template, table, reason) => {
    const result = await merge({ template, table });

    expect(result).toMatchObject({ ok: false, errorParams: { reason } });
  });

  it('reads a JSON table and refuses a nested one', async () => {
    const good = await merge({
      template: '{{Name}}={{Age}}',
      table: '[{"Name":"A","Age":3}]',
      tableFormat: FileFormat.JSON,
    });
    const bad = await merge({
      template: '{{Name}}',
      table: '[{"Name":{"first":"A"}}]',
      tableFormat: FileFormat.JSON,
    });

    expect(await texts(good)).toEqual(['A=3']);
    expect(bad).toMatchObject({ ok: false, errorParams: { reason: MailMergeReason.BAD_TABLE } });
  });
});

describe('mail merge limits', () => {
  it('refuses over the row limit with the numbers', async () => {
    const result = await merge({ template: '{{Name}}', settings: { maxRows: 1 } });

    expect(result).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'rows', got: 2, max: 1 },
    });
  });

  it('refuses more separate files than allowed, and zips them when asked', async () => {
    const limits = { maxOutputFiles: 1 };
    const separate = await merge({ template: '{{Name}}', limits });
    const zipped = await merge({ template: '{{Name}}', output: FileFormat.ZIP, limits });

    expect(separate).toMatchObject({ ok: false, errorParams: { limit: 'outputFiles' } });
    expect(zipped.ok && zipped.outputs).toHaveLength(1);
    const bytes = await readFile(zipped.ok ? zipped.outputs[0].path : '');
    const entries = await readPackage(bytes, { maxEntries: 10, maxInflatedBytes: 1000 });
    expect([...entries.keys()]).toEqual(['1-Ali.txt', '2-ليلى.txt']);
  });

  it.each([
    [{ maxOutputBytes: 3 }, {}, 'outputBytes'],
    [{}, { maxFields: 1 }, 'fields'],
    [{}, { maxPlaceholders: 1 }, 'placeholders'],
    [{}, { maxTemplateBytes: 4 }, 'templateBytes'],
  ])('refuses over %o %o', async (limits, settings, limit) => {
    const result = await merge({ template: '{{Name}} {{City}}', limits, settings });

    expect(result).toMatchObject({ ok: false, errorParams: { limit } });
  });

  it('honours the switches', async () => {
    const off = await merge({ template: '{{Name}}', settings: { enabled: false } });
    const single = await merge({
      template: '{{Name}}',
      ops: [MERGE, COMBINE],
      settings: { combinedEnabled: false },
    });

    expect(off).toMatchObject({ ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE });
    expect(single).toMatchObject({
      ok: false,
      errorParams: { reason: MailMergeReason.COMBINED_OFF },
    });
  });
});

describe('mail merge of Word templates', () => {
  it('fills a field split across runs, keeping the look and escaping the value', async () => {
    const template = await zipOf(docx(paragraph(run('Dear {{Na', true), run('me}}, hello'))));
    const result = await merge({
      format: FileFormat.DOCX,
      template,
      table: 'Name\n"<A&B>\nsecond"\n',
    });

    const xml = await documentXml(result);
    expect(xml).toContain('&lt;A&amp;B&gt;</w:t><w:br/>');
    expect(xml).toContain('<w:b/>');
    expect(xml).not.toContain('{{');
  });

  it('replaces Word MERGEFIELD codes and drops the data-source link', async () => {
    const simple = `<w:fldSimple w:instr=" MERGEFIELD Name ">${run('«Name»')}</w:fldSimple>`;
    const complex = [
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>',
      '<w:r><w:instrText> MERGEFIELD City \\* MERGEFORMAT </w:instrText></w:r>',
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>',
      run('«City»'),
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
    ].join('');
    const template = await zipOf(
      docx(paragraph(simple, run(' in '), complex), {
        'word/_rels/settings.xml.rels': rels([
          'rId1',
          'mailMergeSource',
          'file:///C:/x.csv',
          'External',
        ]),
      }),
    );

    const xml = await documentXml(await merge({ format: FileFormat.DOCX, template }), 1);

    expect(xml).toContain('ليلى');
    expect(xml).toContain('دبي');
    expect(xml).not.toContain('MERGEFIELD');
    expect(xml).not.toContain('fldChar');
  });

  const mark = (type: string): string => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
  const code = (text: string): string => `<w:r><w:instrText>${text}</w:instrText></w:r>`;
  const field = (instruction: string, result: string): string =>
    `${mark('begin')}${instruction}${mark('separate')}${result}${mark('end')}`;
  const nested = field(code(' MERGEFIELD Name '), run('Ali'));

  it.each([
    ['an IF rule', field(`${code(' IF ')}${nested}${code(' = "M" "Mr" "Ms" ')}`, run('Mr'))],
    [
      'an IF rule over split runs and paragraphs',
      `${mark('begin')}${code(' I')}${code('F ')}</w:p><w:p>${mark('begin')}${code(' MERGE')}${code('FIELD Name ')}${mark('end')}${code(' = "M" "Mr" ""')}${mark('separate')}${run('Mr')}${mark('end')}`,
    ],
    [
      'a simple field in a formula',
      field(
        `${code(' = 2 * ')}<w:fldSimple w:instr=" MERGEFIELD Name ">${run('3')}</w:fldSimple>`,
        run('6'),
      ),
    ],
    ['a placeholder in a rule', field(code(' IF "{{Name}}" = "M" "Mr" "Ms" '), run('Mr'))],
    [
      'a simple IF rule',
      `<w:fldSimple w:instr=' IF "{{Name}}" = "M" "Mr" '>${run('Mr')}</w:fldSimple>`,
    ],
    ['a next-record rule', field(code(' NEXT '), run(''))],
    ['a skip rule', field(code(' SKIPIF 1 = 1 '), run(''))],
  ])('refuses %s instead of giving every row the saved result', async (_, content) => {
    const template = await zipOf(docx(paragraph(run('Dear {{Name}} '), content)));

    expect(await merge({ format: FileFormat.DOCX, template })).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { reason: MailMergeReason.FIELD_RULE },
    });
  });

  it('fills a merge field shown as the result of another field, and keeps other fields', async () => {
    const link = field(code(' HYPERLINK "https://claw-ai.co" '), nested);
    const template = await zipOf(docx(paragraph(link, field(code(' PAGE '), run('1')))));

    const xml = await documentXml(await merge({ format: FileFormat.DOCX, template }), 1);

    expect(xml).toContain('ليلى');
    expect(xml).toContain('HYPERLINK');
    expect(xml).toContain(' PAGE ');
    expect(xml).not.toContain('MERGEFIELD');
  });

  it('combines rows with page breaks and one final section', async () => {
    const template = await zipOf(
      docx(`${paragraph(run('{{Name}}'))}<w:sectPr><w:pgSz w:w="1"/></w:sectPr>`),
    );

    const result = await merge({ format: FileFormat.DOCX, template, ops: [MERGE, COMBINE] });

    const xml = await documentXml(result);
    expect(xml.match(/w:type="page"/gu)).toHaveLength(1);
    expect(xml.match(/<w:sectPr/gu)).toHaveLength(1);
    expect(xml).toContain('Ali');
    expect(xml).toContain('ليلى');
  });

  it.each([
    ['not a zip', Buffer.from('hello'), FileErrorCode.SOURCE_CORRUPT],
    ['an encrypted file', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1]), 'PASSWORD_REQUIRED'],
  ])('refuses %s', async (_, template, errorCode) => {
    const result = await merge({ format: FileFormat.DOCX, template });

    expect(result).toMatchObject({ ok: false, errorCode });
  });

  it('refuses macros and entity bombs', async () => {
    const macros = await zipOf(docx(paragraph(run('{{Name}}')), { 'word/vbaProject.bin': 'x' }));
    const bomb = await zipOf(
      docx('', {
        'word/document.xml': '<!DOCTYPE d [<!ENTITY a "aaaa">]><d>&a;</d>',
      }),
    );

    expect(await merge({ format: FileFormat.DOCX, template: macros })).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.REFUSED_UNSAFE,
    });
    expect(await merge({ format: FileFormat.DOCX, template: bomb })).toMatchObject({
      ok: false,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
    });
  });
});

describe('mail merge as a reader of the letters sees it', () => {
  it('writes the days, times and amounts of a workbook as the sheet shows them', async () => {
    const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const styles = `<styleSheet xmlns="${main}"><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="20"/></cellXfs></styleSheet>`;
    const line = (at: number, ...cells: [number, string][]): string =>
      `<row r="${at}">${cells.map(([style, value], index) => `<c r="${'ABC'.charAt(index)}${at}" s="${style}"><v>${value}</v></c>`).join('')}</row>`;
    const heads = ['Due', 'Sum', 'Start']
      .map((name, index) => {
        return `<c r="${'ABC'.charAt(index)}1" t="inlineStr"><is><t>${name}</t></is></c>`;
      })
      .join('');
    const rows = [
      `<row r="1">${heads}</row>`,
      line(2, [1, '46392'], [0, '0.30000000000000004'], [2, '0.375']),
      line(3, [1, '46392.5'], [0, '1500'], [2, '0.5']),
    ].join('');
    const table = await zipOf(
      xlsx(rows, {
        'xl/styles.xml': styles,
        'xl/_rels/workbook.xml.rels': rels(
          ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
          ['rId2', 'styles', 'styles.xml'],
        ),
      }),
    );
    const result = await merge({
      template: '{{Due}} {{Sum}} {{Start}}',
      table,
      tableFormat: FileFormat.XLSX,
    });
    expect(await texts(result)).toEqual(['2027-01-05 0.3 09:00', '2027-01-05 12:00 1500 12:00']);
  });

  it('repeats no paragraph id in the copies of one document', async () => {
    const body = `<w:p xmlns:w14="urn:w14" w14:paraId="1A2B" w14:textId="77">${run('{{Name}}')}</w:p>`;
    const result = await merge({
      format: FileFormat.DOCX,
      template: await zipOf(docx(body)),
      ops: [MERGE, COMBINE],
    });
    const xml = await documentXml(result);
    expect(xml).toContain('Ali');
    expect(xml).not.toMatch(/paraId|textId/u);
  });

  it('fills a template that Word for the web saved', async () => {
    const usual = docx(paragraph(run('{{Name}}')));
    const template = await zipOf({
      '[Content_Types].xml': (usual['[Content_Types].xml'] ?? '').replace('document', 'document2'),
      '_rels/.rels': rels(['rId1', 'officeDocument', 'word/document2.xml']),
      'word/document2.xml': usual['word/document.xml'] ?? '',
    });
    expect(await documentXml(await merge({ format: FileFormat.DOCX, template }))).toContain('Ali');
  });
});

describe('mail merge contract', () => {
  it('supports only a mail-merge op', () => {
    const engine = createMailMergeEngine();

    expect(engine.supports(FileFormat.CSV, MERGE, FileFormat.DOCX)).toBe(true);
    expect(engine.supports(FileFormat.DOCX, null, FileFormat.DOCX)).toBe(false);
    expect(engine.supports(FileFormat.PDF, MERGE, FileFormat.PDF)).toBe(false);
  });

  it('translates every reason in all 13 locales', () => {
    const locales = Object.values(mailMergeTranslations);

    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      expect(new Set(Object.keys(locale))).toEqual(new Set<string>(Object.values(MailMergeReason)));
    }
  });

  it('refuses a JSON table that padding would blow up, before a row is built', async () => {
    const started = cpuMs();
    const wide = Array.from({ length: 400 }, (_, row) =>
      Object.fromEntries(Array.from({ length: 400 }, (_unused, at) => [`k${row}_${at}`, 1])),
    );
    const result = await merge({
      template: '{{k0_0}}',
      table: JSON.stringify(wide),
      tableFormat: FileFormat.JSON,
      settings: { maxRows: 1000 },
    });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'columns' },
    });
    const many = await merge({
      template: '{{a}}',
      table: JSON.stringify(Array.from({ length: 50 }, () => ({ a: 1 }))),
      tableFormat: FileFormat.JSON,
      settings: { maxRows: 10 },
    });
    expect(many).toMatchObject({ errorParams: { limit: 'rows', got: 50, max: 10 } });
    expect(cpuMs() - started).toBeLessThan(3000);
  });

  it('takes the column written exactly, then the first that reads the same', async () => {
    const table = 'name,NAME,Name\nfirst,second,third\n';
    expect(await texts(await merge({ template: '{{NAME}}', table }))).toEqual(['second']);
    expect(await texts(await merge({ template: '{{ nAmE }}', table }))).toEqual(['first']);
  });

  it('never cuts a letter in two when it shortens a file name', async () => {
    const result = await merge({ template: '{{Name}}', table: `Name\n${'𐐀'.repeat(90)}\n` });
    expect(result.ok && result.outputs[0].suggestedName).toBe(`1-${'𐐀'.repeat(60)}.txt`);
  });

  it('stops a combined document at the row that passes the size limit', async () => {
    const table = `Name\n${'x'.repeat(50)}\n${'y'.repeat(50)}\n`;
    const options = { template: '{{Name}}', table, ops: [MERGE, COMBINE] };
    const result = await merge({ ...options, limits: { maxOutputBytes: 80 } });
    expect(result).toMatchObject({
      errorCode: FileErrorCode.LIMIT_EXCEEDED,
      errorParams: { limit: 'outputBytes', got: 100, max: 80 },
    });
  });
});
