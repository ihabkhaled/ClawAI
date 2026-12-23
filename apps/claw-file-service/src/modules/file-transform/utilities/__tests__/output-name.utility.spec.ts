import { FileEngineId, FileFormat } from '@claw/shared-types';

import type { TransformJob } from '../../types/file-transform.types';
import { outputName, outputNames } from '../output-name.utility';

describe('outputName', () => {
  it.each([
    ['report.docx', FileFormat.PDF, 'report.pdf'],
    ['photos.tar.gz', FileFormat.ZIP, 'photos.zip'],
    ['Q3 v1.2 final', FileFormat.PDF, 'Q3 v1.2 final.pdf'],
    ['تقرير المبيعات.xlsx', FileFormat.CSV, 'تقرير المبيعات.csv'],
    ['a/b\\c:d?.txt', FileFormat.MD, 'a_b_c_d_.md'],
    ['../../etc/passwd', FileFormat.TXT, '____etc_passwd.txt'],
    ['invoice.exe.pdf', FileFormat.PDF, 'invoice_exe.pdf'],
    ['photo\u202Egpj.exe', FileFormat.PNG, 'photogpj_exe.png'],
    ['  ...  ', FileFormat.PDF, '_.pdf'],
    ['', FileFormat.PDF, 'file.pdf'],
    ['.pdf', FileFormat.PDF, 'file.pdf'],
  ])('%j as %s is %j', (proposed, format, expected) => {
    expect(outputName(proposed, format)).toBe(expected);
  });

  it('cuts a long name by whole characters', () => {
    const name = outputName('😀'.repeat(300), FileFormat.PDF);

    expect([...name]).toHaveLength(124);
    expect(Buffer.from(name).toString()).toBe(name);
  });
});

describe('outputNames', () => {
  const job = (
    names: string[],
    engine = FileEngineId.DATA,
    outputNameAsked?: string,
  ): TransformJob =>
    ({
      engine,
      request: { outputName: outputNameAsked },
      sources: names.map((name) => ({ name })),
    }) as never;
  const made = (
    suggestedName: string | undefined,
    sources?: number[],
    format = FileFormat.JSON,
  ) => ({
    format,
    bytes: 1,
    suggestedName,
    sources,
  });

  it.each([
    [
      'a lone conversion keeps its source’s name',
      job(['sales.csv']),
      [made('data.json')],
      ['sales.json'],
    ],
    ['the user’s words win', job(['sales.csv'], undefined, 'Q3'), [made('data.json')], ['Q3.json']],
    [
      'several inputs in one file take the engine’s name',
      job(['a.csv', 'b.csv']),
      [made('comparison.json')],
      ['comparison.json'],
    ],
    [
      'a batch keeps each source’s name, not three times "data"',
      job(['a.csv', 'b.csv']),
      [made('data.json', [0]), made('data.json', [1])],
      ['a.json', 'b.json'],
    ],
    [
      'pages of one document take the engine’s names',
      job(['a.pdf']),
      [made('page-1.json', [0]), made('page-2.json', [0])],
      ['page-1.json', 'page-2.json'],
    ],
    [
      'the user’s words name several files too, told apart',
      job(['a.pdf'], undefined, 'scan'),
      [made('page-1.json'), made('page-2.json')],
      ['scan.json', 'scan 2.json'],
    ],
    [
      'equal names are told apart, whatever their case',
      job(['x/Data.csv', 'y/data.csv']),
      [made('Report.json'), made('report.json')],
      ['Report.json', 'report 2.json'],
    ],
    [
      'a file taken out of an archive keeps its own name',
      job(['all.zip'], FileEngineId.ARCHIVE),
      [made('inner.json')],
      ['inner.json'],
    ],
    [
      'a converted archive keeps the name of the archive',
      job(['all.7z'], FileEngineId.ARCHIVE),
      [made('archive.zip', undefined, FileFormat.ZIP)],
      ['all.zip'],
    ],
    ['no name at all', job(['sales.csv', 'b.csv']), [made(undefined, [7])], ['file.json']],
  ])('%s', (_label, given, outputs, expected) => {
    expect(outputNames(given, outputs)).toEqual(expected);
  });
});
