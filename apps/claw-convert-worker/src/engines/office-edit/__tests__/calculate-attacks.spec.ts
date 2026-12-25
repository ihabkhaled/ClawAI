import { FileFormat } from '@claw/shared-types';

import type { CalculationLimits } from '../calculate/calculate.types';
import { EditOpKind } from '../enums/office-edit.enum';
import { settleFormulas } from '../utilities/stale-values.utility';
import { edit, xlsx, zipOf } from './office.fixture';
import { cpuMs } from '../../../core/__tests__/cpu-time.fixtures';

/**
 * Small workbooks that ask for far too much. The edit is still made, soon after the time an admin allows,
 * and without the memory of the whole worker. `scripts/qa/file-studio` runs the big ones in a container.
 */
const LIMITS: CalculationLimits = {
  maxCalculatedFormulas: 50_000,
  maxCalculationMs: 300,
  maxCalculationBytes: 20_000_000,
};
// Far above the 300 ms, for a busy machine; the attacks took from 5 seconds to minutes.
const SOON_MS = 4000;

const A1 = '<c r="A1"><v>1</v></c>';

/** As many repeats as fit into one formula. */
function filled(unit: (index: number) => string, length = 8000): string {
  let text = '';
  for (let index = 0; text.length + unit(index).length <= length; index += 1) {
    text += unit(index);
  }
  return text.slice(0, -1);
}

function rows(count: number, cells: (row: number) => string): string {
  return Array.from(
    { length: count },
    (_, index) => `<row r="${String(index + 1)}">${index === 0 ? A1 : ''}${cells(index + 1)}</row>`,
  ).join('');
}

/** One formula filled down a column from its first row. */
function shared(column: string, count: number, formula: string): (row: number) => string {
  return (row) => {
    const at = `${column}${String(row)}`;
    const first = `<f t="shared" si="0" ref="${column}1:${column}${String(count)}">${formula}</f>`;
    return `<c r="${at}">${row === 1 ? first : '<f t="shared" si="0"/>'}</c>`;
  };
}

const text = (at: string, value: string): string =>
  `<c r="${at}" t="inlineStr"><is><t>${value}</t></is></c>`;

/** Milliseconds, megabytes kept at the end, and the size of the sheet that comes out. */
function settle(cells: string): { ms: number; megabytes: number; size: number } {
  const pack = new Map(
    Object.entries(xlsx(cells)).map(([name, xml]) => [name, Buffer.from(xml, 'utf8')]),
  );
  const start = cpuMs();
  const before = process.memoryUsage().rss;
  settleFormulas(
    pack,
    [{ kind: EditOpKind.SET_CELL, cell: 'A1', value: 2 }],
    new Map(pack),
    LIMITS,
  );
  return {
    ms: cpuMs() - start,
    megabytes: (process.memoryUsage().rss - before) / 1_048_576,
    size: pack.get('xl/worksheets/sheet1.xml')?.length ?? 0,
  };
}

describe('formulas made to use up the machine', () => {
  it.each([
    [
      'thousands of references in every step of a long chain',
      rows(4000, (row) =>
        row === 1
          ? ''
          : `<c r="A${String(row)}">${
              row === 2
                ? `<f t="shared" si="0" ref="A2:A4000">SUM(${filled(() => 'A1,')})</f>`
                : '<f t="shared" si="0"/>'
            }</c>`,
      ),
    ],
    [
      'blank areas as wide as the sheet',
      rows(3000, shared('B', 3000, `$A$1+SUM(${filled(() => '$C$9:$XFD$9,')})`)),
    ],
    [
      'one long column named again and again',
      rows(
        20_000,
        (row) =>
          `<c r="C${String(row)}"><v>1</v></c>${row === 1 ? `<c r="D1"><f>A1+COUNTIFS(${filled(() => 'C:C,1,')})</f></c>` : ''}`,
      ),
    ],
    [
      'a long text compared letter by letter',
      rows(
        3000,
        (row) =>
          (row === 2 ? text('A2', '\uFDFA'.repeat(16_000)) : '') +
          (row === 3 ? text('A3', '\uFDFB'.repeat(16_000)) : '') +
          shared('B', 3000, 'IF($A$2=$A$3,1,2)+$A$1')(row),
      ),
    ],
    [
      'a long text compared with a column inside SUMPRODUCT',
      rows(
        3000,
        (row) =>
          text(`C${String(row)}`, 'x') +
          (row === 1 ? '<c r="D1"><f>SUMPRODUCT(($E$2=C1:C3000)*1)+A1</f></c>' : '') +
          (row === 2 ? text('E2', '\uFDFA'.repeat(30_000)) : ''),
      ),
    ],
  ])('gives up in time on %s', (_, cells) => {
    const { ms, megabytes } = settle(cells);
    expect(ms).toBeLessThan(SOON_MS);
    expect(megabytes).toBeLessThan(500);
  });

  it('does not let a long text multiply into every row', () => {
    const cells = rows(
      5000,
      (row) =>
        (row === 2 ? text('A2', 'x'.repeat(32_000)) : '') +
        shared('B', 5000, 'UPPER($A$2)&amp;$A$1')(row),
    );
    expect(settle(cells).size).toBeLessThan(LIMITS.maxCalculationBytes);
  });

  it('works through very many array formulas and wide ones', () => {
    const arrays = rows(
      8000,
      (row) =>
        `<c r="B${String(row)}"><f t="array" ref="B${String(row)}:C${String(row)}">NOW()+A1</f></c>`,
    );
    expect(settle(arrays).ms).toBeLessThan(SOON_MS);
    const backwards = rows(
      4000,
      (row) =>
        `<c r="B${String(row)}"><f>${row === 1 ? 'A1' : `SUM(${filled(() => `C${String(row)}:D${String(row)},`, 400)})`}</f></c>${
          row === 1 ? '<c r="E1"><f t="array" ref="E1:XFD1">A1</f></c>' : ''
        }`,
    );
    expect(settle(backwards).ms).toBeLessThan(SOON_MS);
  });

  it('reads thousands of quotes in every formula', () => {
    const quotes = rows(200, (row) => `<c r="B${String(row)}"><f>A1+${"'".repeat(8000)}</f></c>`);
    expect(settle(quotes).ms).toBeLessThan(SOON_MS);
  });
});

/** The edit used to fail as a whole, because of one formula nobody asked to change. */
it.each([
  [
    'AND over a very long column',
    rows(
      130_000,
      (row) =>
        `<c r="C${String(row)}"><v>1</v></c>${row === 1 ? '<c r="D1"><f>AND(A1=1,C:C)</f></c>' : ''}`,
    ),
  ],
  ['thousands of percent signs', rows(1, () => `<c r="B1"><f>A1${'%'.repeat(8000)}</f></c>`)],
])(
  'still makes the edit beside %s',
  async (_, cells) => {
    const { result, dispose } = await edit({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(cells)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'A1', value: 2 }],
    });
    await dispose();
    expect(result).toMatchObject({ ok: true });
    // Not a speed limit: what is proven is that the edit is made. 130,000 rows take a while.
  },
  120_000,
);

const PROTOTYPE_NAMES = [
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
];

describe('names that every JavaScript object already has', () => {
  const workbook = (names: string): Record<string, string> => {
    const base = xlsx(
      `<row r="1">${A1}${PROTOTYPE_NAMES.map((name, at) => `<c r="${String.fromCodePoint(66 + at)}1"><f>${name}+1</f></c>`).join('')}</row>`,
    );
    return {
      ...base,
      'xl/workbook.xml': (base['xl/workbook.xml'] ?? '').replace('<calcPr/>', `${names}<calcPr/>`),
    };
  };
  const defined = `<definedNames>${PROTOTYPE_NAMES.map((name) => `<definedName name="${name}">Sales!$A$1</definedName>`).join('')}</definedNames>`;

  it.each([
    ['not defined', ''],
    ['defined as a cell', defined],
  ])('are plain names when they are %s', async (_, names) => {
    const { result, parts, dispose } = await edit({
      format: FileFormat.XLSX,
      content: await zipOf(workbook(names)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'A1', value: 2 }],
    });
    await dispose();
    expect(result).toMatchObject({ ok: true });
    const sheet = parts.get('xl/worksheets/sheet1.xml')?.toString('utf8') ?? '';
    // A name nobody defined has no result; one that was defined reads its cell. Never a function's text.
    expect(sheet).not.toMatch(/native code|\[object|undefined|NaN/u);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.keys(Object.prototype)).toEqual([]);
  });

  it('is not a way to reach a sheet or a cell of the workbook by its inherited property', async () => {
    const cells = rows(
      1,
      () =>
        `<c r="B1"><f>constructor!A1</f></c><c r="C1"><f>__proto__!A1+toString!A1</f></c><c r="D1"><f>INDEX(valueOf,1)</f></c>`,
    );
    const { result, dispose } = await edit({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(cells)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'A1', value: 2 }],
    });
    await dispose();
    expect(result).toMatchObject({ ok: true });
  });
});

describe('a formula nested far deeper than Excel allows', () => {
  it.each([
    ['brackets', `${'('.repeat(100_000)}A1${')'.repeat(100_000)}`],
    ['functions', `${'IF(A1,'.repeat(20_000)}1${',1)'.repeat(20_000)}`],
    ['negations', `${'-'.repeat(100_000)}A1`],
    ['unclosed', '('.repeat(500_000)],
  ])('is refused as not sure, without a stack overflow (%s)', async (_, formula) => {
    const cells = rows(1, () => `<c r="B1"><f>${formula}</f></c>`);
    const start = cpuMs();
    const { result, dispose } = await edit({
      format: FileFormat.XLSX,
      content: await zipOf(xlsx(cells)),
      operations: [{ kind: EditOpKind.SET_CELL, cell: 'A1', value: 2 }],
    });
    await dispose();
    expect(result).toMatchObject({ ok: true });
    expect(cpuMs() - start).toBeLessThan(SOON_MS);
  });
});
