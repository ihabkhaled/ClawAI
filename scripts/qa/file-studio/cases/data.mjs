/**
 * Data files and comparisons, through the real worker. Run: node scripts/qa/file-studio/run-worker-cases.mjs data
 * Every output is read here by code that is not the engine's; `data.check.py` then opens each one with openpyxl,
 * pyarrow, SQLite, LibreOffice and Python's own parsers. Foreign source files: ../fixtures/data (make.py).
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const FIXTURES = '/qa/fixtures/data';

/** RFC 4180, written here so that a mistake of the engine's CSV library cannot hide. */
function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = text.replace('\uFEFF', '');
  for (let at = 0; at < source.length; at += 1) {
    const char = source[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === delimiter || char === '\n') {
      row.push(cell.replace(/\r$/u, ''));
      cell = '';
      if (char === '\n') {
        rows.push(row);
        row = [];
      }
    } else cell += char;
  }
  return rows;
}

const plain = (xml) =>
  xml
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

export async function run(kit) {
  let made = 0;
  const t = {
    case: kit.step,
    check: kit.check,
    file: kit.file,
    /** The output files of a job that must work, each knowing its place in the manifest. */
    async job(...args) {
      const { files, ...reply } = await kit.job(...args);
      return files.map((file) => ({ ...file, reply, index: made++ }));
    },
    /** The job must be refused, and the refusal must say `words`. */
    refuses: (name, words, attempt) =>
      kit.step(name, async () => {
        const said = await attempt().then(
          () => 'accepted',
          (error) => error.message,
        );
        kit.check(said.includes(words), `wanted ${words}, got ${said}`);
      }),
    /** What data.check.py must find in this output: `rows` is the whole table, header first. */
    keep: (output, label, facts = {}) => kit.expects({ label, ...facts }, output.index),
    asInput: ({ path, format, name }) => ({ path, format, name }),
  };
  const JSZip = kit.load('jszip');
  const text = async (output) => (await readFile(output.path, 'utf8')).replace('\uFEFF', '');
  const rows = async (output, delimiter) => parseCsv(await text(output), delimiter);
  const parsed = async (output) => JSON.parse(await text(output));
  const equal = (got, want, what = 'value') =>
    t.check(
      JSON.stringify(got) === JSON.stringify(want),
      `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`,
    );
  const data = (inputs, format, ops, extra) =>
    t.job('data', Array.isArray(inputs) ? inputs : [inputs], format, ops, extra);
  const one = async (...args) => {
    const outputs = await data(...args);
    t.check(outputs.length === 1, `${String(outputs.length)} outputs`);
    return outputs[0];
  };
  const back = async (output) => rows(await one(t.asInput(output), 'csv'));
  const column = async (output, at) => (await rows(output)).slice(1).map((row) => row[at]);
  const fixture = async (name) => t.file(name, await readFile(`${FIXTURES}/${name}`));
  const encoded = (words, encoding) =>
    execFileSync('iconv', ['-f', 'UTF-8', '-t', encoding], { input: words });

  /** One sheet read from its raw XML. */
  const sheet = async (output) => {
    const zip = await JSZip.loadAsync(await readFile(output.path));
    const part = async (name) => (await zip.file(name)?.async('string')) ?? '';
    const names = Object.keys(zip.files).filter((name) => /worksheets\/[^/]+\.xml$/u.test(name));
    const xml = await part(names.sort()[0]);
    const strings = [...(await part('xl/sharedStrings.xml')).matchAll(/<si>(.*?)<\/si>/gsu)].map(
      ([, body]) =>
        plain([...body.matchAll(/<t[^>]*>(.*?)<\/t>/gsu)].map(([, words]) => words).join('')),
    );
    const cells = [...xml.matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/gsu)].map(
      ([, head, body = '']) => {
        const type = /\bt="(\w+)"/u.exec(head)?.[1] ?? 'n';
        const raw = /<(?:v|t)(?: [^>]*)?>(.*?)<\/(?:v|t)>/su.exec(body)?.[1] ?? '';
        return {
          ref: /\br="([A-Z]+\d+)"/u.exec(head)?.[1],
          type,
          value: type === 's' ? strings[Number(raw)] : plain(raw),
          formula: /<f[\s>]/u.test(body),
        };
      },
    );
    const at = (ref) => cells.find((cell) => cell.ref === ref) ?? {};
    return { cells, at, styles: await part('xl/styles.xml') };
  };

  // ------------------------------------------------------------------------------------------------ pairs
  const PEOPLE =
    'الاسم,المدينة,price,qty,code,note\n' +
    'منى,القاهرة,19.99,3,007,"a, b"\n' +
    'Omar,Giza,5.00,10,012,"he said ""hi"""\n' +
    'Zoë,Köln,100.50,2,100,"two\nlines"\n';
  const people = await t.file('people.csv', PEOPLE);
  /** 5.00 may come back as 5 (the value), never as anything else. */
  const spelled = (table) =>
    table.map((row) =>
      row.map((cell, at) => (at === 2 && /^\d/u.test(cell) ? String(Number(cell)) : cell)),
    );
  const wanted = spelled(parseCsv(PEOPLE));
  for (const from of ['csv', 'tsv', 'json', 'yaml', 'xml', 'toml', 'xlsx', 'ods', 'parquet']) {
    await t.case(`pair ${from} to every format, and back without losing a value`, async () => {
      const source = from === 'csv' ? people : t.asInput(await one(people, from));
      for (const to of [
        'csv',
        'tsv',
        'json',
        'yaml',
        'xml',
        'toml',
        'xlsx',
        'ods',
        'parquet',
        'sql',
      ]) {
        const out = await one(source, to);
        t.keep(out, `${from}-to.${to}`, { rows: wanted });
        if (to !== 'sql') equal(spelled(await back(out)), wanted, `${from}-${to}`);
      }
    });
  }
  await t.case('pair txt with tabs to xlsx', async () => {
    const out = await one(await t.file('list.txt', 'a\tb\n1\t2\n3\t4\n'), 'xlsx');
    equal((await sheet(out)).at('B3').value, '4');
  });

  // ------------------------------------------------------------------------------------ numbers and dates
  await t.case(
    'prices with two decimals are numbers in the sheet and still show 5.00',
    async () => {
      const { at, styles } = await sheet(await one(people, 'xlsx'));
      equal([at('C2').type, Number(at('C2').value)], ['n', 19.99]);
      equal([at('C3').type, Number(at('C3').value)], ['n', 5]);
      t.check(/numFmtId="2"|0\.00/u.test(styles), 'no two-decimal format');
      equal(at('E2').value, '007', 'code');
    },
  );
  await t.case('version numbers stay as written', async () => {
    const out = await one(await t.file('v.csv', 'version,x\n1.1,1\n1.10,2\n1.2.3,3\n'), 'json');
    equal(
      (await parsed(out)).map((row) => row.version),
      ['1.1', '1.10', '1.2.3'],
    );
  });
  await t.case('ISO dates in a csv are real dates in xlsx and ods', async () => {
    const source = await t.file('days.csv', 'day,n\n2024-01-05,1\n2024-02-29,2\n,3\n');
    const xlsx = await one(source, 'xlsx');
    equal(Number((await sheet(xlsx)).at('A2').value), 45_296);
    const ods = await one(source, 'ods');
    for (const out of [xlsx, ods]) {
      t.keep(out, `days.${out.format}`, {
        rows: [
          ['day', 'n'],
          ['2024-01-05', '1'],
          ['2024-02-29', '2'],
          ['', '3'],
        ],
      });
      equal((await back(out))[2], ['2024-02-29', '2']);
    }
  });
  await t.case('phone numbers and dashes are not changed by the formula guard', async () => {
    const source = await t.file(
      'p.csv',
      'who,phone,x\nMona,+201001234567,-\nOmar,+20 100 123,-5%\n',
    );
    equal((await rows(await one(source, 'tsv'), '\t')).slice(1), [
      ['Mona', '+201001234567', '-'],
      ['Omar', '+20 100 123', '-5%'],
    ]);
  });
  await t.case('formula-like text is defused in csv and stays text in xlsx', async () => {
    const source = await t.file(
      'evil.json',
      JSON.stringify([
        { a: "=cmd|' /C calc'!A0", b: '+SUM(A1:A9)', c: '@x', d: '-1+cmd' },
        { a: '=1+1', b: 'x', c: 'ok', d: '-7' },
      ]),
    );
    const [, first, second] = await rows(await one(source, 'csv'));
    equal(first, ["'=cmd|' /C calc'!A0", "'+SUM(A1:A9)", "'@x", "'-1+cmd"]);
    equal([second[0], second[3]], ["'=1+1", '-7']);
    const { cells } = await sheet(await one(source, 'xlsx'));
    t.check(cells.length > 0 && cells.every((cell) => !cell.formula), 'a live formula');
  });
  await t.case('long ids and card numbers keep their digits', async () => {
    const IDS = [
      ['id', 'card'],
      ['9007199254740993', '4111111111111111111'],
      ['12', '5'],
    ];
    const source = await t.file('ids.csv', `${IDS.map((row) => row.join(',')).join('\n')}\n`);
    for (const format of ['json', 'yaml', 'xlsx', 'ods', 'parquet', 'sql']) {
      const out = await one(source, format);
      t.keep(out, `ids.${format}`, { rows: IDS });
      if (format !== 'sql') {
        equal((await back(out))[1], ['9007199254740993', '4111111111111111111'], format);
      }
    }
  });
  await t.case('year columns stay in their place', async () => {
    const source = await t.file('years.csv', 'city,2023,2022,total\nCairo,5,4,9\nGiza,1,2,3\n');
    for (const format of ['json', 'yaml', 'xml', 'xlsx', 'parquet']) {
      const out = await one(source, format);
      t.keep(out, `years.${format}`);
      const [header, first] = await back(out);
      equal(
        header.map((name) => name.replace(/^_/u, '')),
        ['city', '2023', '2022', 'total'],
        format,
      );
      equal(first, ['Cairo', '5', '4', '9'], format);
    }
  });

  // -------------------------------------------------------------------------------------- foreign sources
  const SALES = [
    ['المنتج', 'Qty', 'Price', 'Total', 'Day', 'Seen at', 'Paid', 'Share'],
    ['شاي', '3', '19.99', '59.97', '2024-01-05', '2024-01-05T14:30:00', 'true', '0.15'],
    ['Coffee', '10', '5.5', '55', '2023-12-31', '2023-12-31T08:00:05', 'false', '0.5'],
    ['Sugar', '2', '100', '200', '2024-02-29', '2024-02-29T23:59:59', 'true', '0.35'],
  ];
  const HOURS = [
    ['Who', 'Start', 'Phone'],
    ['Mona', '09:15:00', '+201001234567'],
    ['Omar', '17:00:00', '0100555'],
  ];
  for (const name of ['libreoffice.xlsx', 'libreoffice.ods']) {
    await t.case(`${name}: Arabic sheet, formula results, dates, times, percent`, async () => {
      const [sales, hours] = await data([await fixture(name)], 'csv');
      equal(await rows(sales), SALES);
      equal(await rows(hours), HOURS);
      t.check(sales.name.startsWith('المبيعات'), sales.name);
      t.check(sales.reply.lossNotes?.includes('formulas'), JSON.stringify(sales.reply.lossNotes));
    });
  }
  await t.case('a time of day survives xlsx to xlsx and to json', async () => {
    const source = await fixture('libreoffice.xlsx');
    const book = await one(source, 'xlsx');
    t.keep(book, 'lo-again.xlsx');
    t.check(/hh:mm/iu.test((await sheet(book)).styles), 'the time is not shown');
    const [first] = (await parsed(await one(source, 'json')))['المبيعات'];
    equal([first.Day, first['Seen at']], ['2024-01-05', '2024-01-05T14:30:00']);
  });
  await t.refuses(
    'formulas that were never calculated are refused, not blanked',
    'formula_values',
    async () => data([await fixture('openpyxl-formulas.xlsx')], 'csv'),
  );
  for (const codec of ['snappy', 'gzip', 'zstd', 'brotli', 'none']) {
    await t.case(`parquet from pandas, ${codec}`, async () => {
      const out = await one(await fixture(`pandas-${codec}.parquet`), 'csv');
      equal(await rows(out), [
        ['id', 'الاسم', 'amount', 'day', 'seen', 'price', 'big', 'tags'],
        [
          '1',
          'منى',
          '19.99',
          '2024-01-05',
          '2024-01-05T14:30:00',
          '12.5',
          '9007199254740993',
          '["a","b"]',
        ],
        ['2', 'Omar', '5', '2024-02-29', '2024-02-29T23:59:59', '0.05', '2', '[]'],
        ['', '', '0.1', '', '', '7', '3', '["ج"]'],
      ]);
    });
  }
  await t.refuses(
    'parquet with a codec we cannot open is unsupported, not damaged',
    'UNSUPPORTED_SOURCE',
    async () => data([await fixture('pandas-lz4.parquet')], 'csv'),
  );

  // ---------------------------------------------------------------------------------------- encodings, csv
  const NAMES = 'الاسم;المدينة\nمحمد أحمد;الإسكندرية\nمنى السيد;القاهرة\nعلي حسن;أسوان\n';
  for (const [name, words, encoding, cell] of [
    ['Arabic Windows-1256', NAMES, 'CP1256', 'الإسكندرية'],
    ['Arabic Windows-1256, two short rows', 'الاسم,السن\nمنى,30\n', 'CP1256', 'منى'],
    ['Russian Windows-1251', 'имя;город\nИван;Москва\nОльга;Казань\n', 'CP1251', 'Москва'],
    [
      'German Windows-1252',
      'Name;Straße\nJörg Müller;Königsallee 5\nZoë;Weißdorn €5\n',
      'CP1252',
      'Königsallee 5',
    ],
    ['Japanese Shift JIS', '名前,都市\n田中太郎,東京都\n鈴木花子,大阪府\n', 'CP932', '東京都'],
    ['Spanish Windows-1252', 'nombre;ciudad\nSeñor Muñoz;Logroño\n', 'CP1252', 'Señor Muñoz'],
    ['Turkish Windows-1254', 'ad;şehir\nAyşe;İstanbul\n', 'CP1254', 'İstanbul'],
    ['Chinese GB18030', '姓名,城市\n王小明,北京\n李雷,上海\n', 'GB18030', '北京'],
    ['Korean EUC-KR', '상품,가격\n차,30\n', 'EUC-KR', '상품'],
    ['UTF-16 with its mark', `\uFEFF${NAMES}`, 'UTF-16LE', 'الإسكندرية'],
    ['UTF-16 without a mark', NAMES, 'UTF-16LE', 'الإسكندرية'],
  ]) {
    await t.case(`encoding: ${name}`, async () => {
      const cells = (
        await rows(await one(await t.file('names.csv', encoded(words, encoding)), 'csv'))
      ).flat();
      t.check(cells.includes(cell), JSON.stringify(cells));
    });
  }
  const odd = async (words) => rows(await one(await t.file('odd.csv', words), 'csv'));
  await t.case('csv with an Excel separator line', async () => {
    equal(await odd('sep=;\r\na;b\r\n1,5;2\r\n'), [
      ['a', 'b'],
      ['1,5', '2'],
    ]);
  });
  await t.case('csv with a space after every comma', async () => {
    const got = await odd('name, city, age\nMona, "Giza, Egypt", 30\n');
    equal(got, [
      ['name', 'city', 'age'],
      ['Mona', 'Giza, Egypt', '30'],
    ]);
  });
  await t.case('csv with an inch mark inside a cell', async () => {
    const got = await odd('item,price\nMonitor 27" wide,200\nTV,5\n');
    equal(got, [
      ['item', 'price'],
      ['Monitor 27" wide', '200'],
      ['TV', '5'],
    ]);
  });
  await t.case('csv with old Mac line ends', async () => {
    equal(await odd('a,b\r1,2\r3,4\r'), [
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });
  await t.case('csv with duplicate and empty headers, short and long rows', async () => {
    equal(await odd('id,name,name,\n1,a,b\n2,c,d,e,f\n\n'), [
      ['id', 'name', 'name_2', 'column_4', 'column_5'],
      ['1', 'a', 'b', '', ''],
      ['2', 'c', 'd', 'e', 'f'],
    ]);
  });
  await t.case('headers that no XML name allows stay apart', async () => {
    const source = await t.file(
      'h.csv',
      'Unit Price,Unit-Price,Unit_Price,#,@id,#text\n1,2,3,4,5,6\n7,8,9,1,2,3\n',
    );
    const out = await one(source, 'xml');
    t.keep(out, 'headers.xml');
    const [header, first] = await back(out);
    equal([header.length, [...first].sort()], [6, ['1', '2', '3', '4', '5', '6']]);
  });

  // ---------------------------------------------------------------------------------------------- operations
  const sales = await t.file(
    'sales.csv',
    'التاريخ,العميل,المبلغ,city\n03/02/2024,منى,١٬٢٠٠,Cairo\n15/01/2024,عمر,٣٠٠,Giza\n' +
      '28/12/2023,لينا,٩٠٠٫٥,Cairo\n01/03/2024,منى,٥٠,Giza\n',
  );
  const filter = (at, comparator, value) => ({ type: 'filter', column: at, comparator, value });
  const sort = (at, descending) => ({
    type: 'sort',
    column: at,
    ...(descending && { descending }),
  });
  await t.case('filter Arabic digits over 500', async () => {
    const out = await one(sales, 'xlsx', [filter(3, 'gt', 500)]);
    t.keep(out, 'sales-over-500.xlsx');
    equal(
      (await back(out)).slice(1).map((row) => row[1]),
      ['منى', 'لينا'],
    );
  });
  await t.case('filter with a value typed in Arabic digits', async () => {
    equal(await column(await one(sales, 'csv', [filter(3, 'lt', '٣٠١')]), 1), ['عمر', 'منى']);
  });
  await t.case('filter text: equals, not equals, contains', async () => {
    const pick = async (comparator, value) =>
      column(await one(sales, 'csv', [filter(4, comparator, value)]), 2);
    equal(await pick('eq', 'cairo'), ['١٬٢٠٠', '٩٠٠٫٥']);
    equal(await pick('ne', 'Cairo'), ['٣٠٠', '٥٠']);
    equal(await pick('contains', 'IZ'), ['٣٠٠', '٥٠']);
  });
  await t.case('sort day-first dates by day, both ways', async () => {
    const days = ['28/12/2023', '15/01/2024', '03/02/2024', '01/03/2024'];
    equal(await column(await one(sales, 'csv', [sort(1)]), 0), days);
    equal(await column(await one(sales, 'csv', [sort(1, true)]), 0), [...days].reverse());
  });
  await t.case('filter dates after a day', async () => {
    const out = await one(sales, 'csv', [filter(1, 'gt', '2024-01-31')]);
    equal(await column(out, 0), ['03/02/2024', '01/03/2024']);
  });
  await t.case('sort month-first dates and named months by time', async () => {
    const american = await t.file('us.csv', 'd\n02/15/2024\n12/01/2023\n01/31/2024\n');
    equal(await column(await one(american, 'csv', [sort(1)]), 0), [
      '12/01/2023',
      '01/31/2024',
      '02/15/2024',
    ]);
    const named = await t.file('named.csv', 'd\n5 Apr 2024\n12 Jan 2024\n1 Feb 2024\n');
    equal(await column(await one(named, 'csv', [sort(1)]), 0), [
      '12 Jan 2024',
      '1 Feb 2024',
      '5 Apr 2024',
    ]);
  });
  await t.case('sort numbers, Arabic names, ties and blanks', async () => {
    const source = await t.file('n.csv', 'n,who\n10,b\n9,a\n,z\n-3,c\n9,d\n1.5,e\n');
    equal(await column(await one(source, 'csv', [sort(1)]), 1), ['c', 'e', 'a', 'd', 'b', 'z']);
    equal(await column(await one(sales, 'csv', [sort(2)]), 1), ['عمر', 'لينا', 'منى', 'منى']);
  });
  await t.case('dedupe whole rows and by a column', async () => {
    const source = await t.file('d.csv', 'id,name\n1,منى\n1,منى\n2,منى\n3,Omar\n');
    equal(await column(await one(source, 'csv', [{ type: 'dedupe' }]), 0), ['1', '2', '3']);
    equal(await column(await one(source, 'csv', [{ type: 'dedupe', columns: [2] }]), 0), [
      '1',
      '3',
    ]);
  });
  await t.case('filter, sort, then choose and reorder columns in one go', async () => {
    const ops = [filter(4, 'eq', 'Cairo'), sort(3), { type: 'columns', keep: [3, 2] }];
    const got = (await parsed(await one(sales, 'json', ops))).map((row) =>
      Object.entries(row).flat(),
    );
    equal(got, [
      ['المبلغ', '٩٠٠٫٥', 'العميل', 'لينا'],
      ['المبلغ', '١٬٢٠٠', 'العميل', 'منى'],
    ]);
  });
  await t.case(
    'merge a csv, a workbook and a json by column name, in the asked order',
    async () => {
      const inputs = [
        await t.file('a.csv', 'name,city\nMona,Giza\n'),
        t.asInput(await one(await t.file('b.csv', 'city,name\nRome,Lina\n'), 'xlsx')),
        await t.file('c.json', '[{"name":"Zed","city":"Oslo","age":4}]'),
      ];
      const out = await one(inputs, 'csv', [{ type: 'merge', order: [3, 1, 2] }]);
      equal(await rows(out), [
        ['name', 'city', 'age'],
        ['Zed', 'Oslo', '4'],
        ['Mona', 'Giza', ''],
        ['Lina', 'Rome', ''],
      ]);
    },
  );
  await t.case('merge matches headers that differ only in case and spaces', async () => {
    const inputs = [
      await t.file('a.csv', 'Name,City\nMona,Giza\n'),
      await t.file('b.csv', 'name ,CITY\nLina,Rome\n'),
    ];
    const out = await one(inputs, 'csv', [{ type: 'merge' }]);
    equal(await rows(out), [
      ['Name', 'City'],
      ['Mona', 'Giza'],
      ['Lina', 'Rome'],
    ]);
  });
  await t.case('split by a column, named after its values, and by rows', async () => {
    const parts = await data(sales, 'csv', [{ type: 'split', byColumn: 4 }]);
    equal(
      parts.map((part) => part.name),
      ['Cairo.csv', 'Giza.csv'],
    );
    equal((await data(sales, 'xlsx', [{ type: 'split', every: 3 }])).length, 2);
  });
  await t.case('one sheet of a workbook, and a workbook from two json lists', async () => {
    const book = await fixture('libreoffice.xlsx');
    equal(await rows(await one(book, 'csv', [{ type: 'sheets', keep: [2] }])), HOURS);
    const lists = await t.file(
      'two.json',
      JSON.stringify({ 'A/B': [{ x: 1 }], 'a:b': [{ y: 2 }] }),
    );
    const made = await one(lists, 'xlsx');
    t.keep(made, 'two-sheets.xlsx');
    equal((await data(t.asInput(made), 'csv')).length, 2);
  });
  await t.case('a batch keeps the good file and names the bad one', async () => {
    const outputs = await data([people, await t.file('bad.json', '{"a":')], 'xlsx');
    equal([outputs.length, outputs[0].reply.missed?.[0]?.errorCode], [1, 'SOURCE_CORRUPT']);
  });

  // --------------------------------------------------------------------------------------------- documents
  await t.case(
    'nested json: document formats keep it, a table flattens it and says so',
    async () => {
      const items = [
        { id: 1, dims: { w: 2 } },
        { id: 2, dims: { w: 3 } },
      ];
      const tree = { shop: { name: 'ليلى', open: true, tags: ['a', 'b'], items } };
      const source = await t.file('tree.json', JSON.stringify(tree));
      for (const format of ['yaml', 'toml']) {
        equal(await parsed(await one(t.asInput(await one(source, format)), 'json')), tree, format);
      }
      const list = await t.file('list.json', JSON.stringify(items));
      equal(await rows(await one(list, 'csv')), [
        ['id', 'dims.w'],
        ['1', '2'],
        ['2', '3'],
      ]);
      const flat = await one(source, 'csv');
      t.check(flat.reply.lossNotes?.includes('layout'), 'no layout note');
    },
  );
  await t.case('xml with attributes, CDATA, namespaces and references', async () => {
    const source = await t.file(
      'x.xml',
      '<?xml version="1.0"?><c:catalog xmlns:c="urn:x"><c:book id="1"><c:t>A &amp; B</c:t></c:book>' +
        '<c:book id="2"><c:t><![CDATA[<i>ع</i>]]></c:t></c:book></c:catalog>',
    );
    const cells = (await rows(await one(source, 'csv'))).flat();
    t.check(
      ['A & B', '<i>ع</i>', '1', '2'].every((cell) => cells.includes(cell)),
      JSON.stringify(cells),
    );
  });
  await t.case('yaml: NO stays text, anchors, dates, several documents', async () => {
    const source = await t.file('y.yaml', 'base: &b {country: NO, day: 2024-01-05}\nother: *b\n');
    equal((await parsed(await one(source, 'json'))).other, { country: 'NO', day: '2024-01-05' });
    equal(await rows(await one(await t.file('m.yaml', 'a: 1\n---\na: 2\n'), 'csv')), [
      ['a'],
      ['1'],
      ['2'],
    ]);
  });
  await t.case('toml dates and times', async () => {
    const source = await t.file(
      't.toml',
      '[[r]]\nd = 2024-01-05\nt = 07:32:00\nz = 2024-01-05T07:32:00Z\n',
    );
    const want = [
      ['d', 't', 'z'],
      ['2024-01-05', '07:32:00', '2024-01-05T07:32:00Z'],
    ];
    equal(await rows(await one(source, 'csv')), want);
    const book = await one(source, 'xlsx');
    t.keep(book, 'toml.xlsx');
    equal(await back(book), want);
  });
  await t.case('one json value per line, with year keys', async () => {
    const source = await t.file('l.json', '{"a":1,"2020":2}\n{"a":3,"2020":4}\n');
    equal(await rows(await one(source, 'csv')), [
      ['a', '2020'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  // --------------------------------------------------------------------------------------- size and limits
  const lines = ['id,name,city,price,qty,day,code,note'];
  for (let id = 1; id <= 100_000; id += 1) {
    const price = (id / 100).toFixed(2);
    lines.push(
      `${String(id)},اسم ${String(id)},Cairo,${price},${String(id % 7)},2024-01-05,00${String(id)},x`,
    );
  }
  const long = await t.file('long.csv', `${lines.join('\n')}\n`);
  for (const format of ['parquet', 'json', 'xlsx', 'ods']) {
    await t.case(`100,000 rows by 8 columns to ${format} and back`, async () => {
      const out = await one(long, format);
      t.keep(out, `long.${format}`, { count: 100_000 });
      const got = await back(out);
      equal(
        [got.length, got[100_000].slice(0, 3), got[100_000][6]],
        [100_001, ['100000', 'اسم 100000', 'Cairo'], '00100000'],
      );
    });
  }
  await t.case('100,000 rows sorted', async () => {
    equal((await rows(await one(long, 'csv', [sort(1, true)])))[1][0], '100000');
  });
  await t.case('500 columns wide', async () => {
    const names = Array.from({ length: 500 }, (_, at) => `c${String(at + 1)}`);
    const source = await t.file(
      'w.csv',
      `${names.join(',')}\n${names.map((_, at) => String(at)).join(',')}\n`,
    );
    for (const format of ['xlsx', 'ods', 'xml', 'parquet']) {
      equal((await back(await one(source, format)))[1].at(-1), '499', format);
    }
  });
  await t.refuses('501 columns', '"columns"', async () =>
    data(
      await t.file(
        'w.csv',
        `${Array.from({ length: 501 }, (_, at) => `c${String(at)}`).join(',')}\n1\n`,
      ),
      'xlsx',
    ),
  );
  await t.refuses('rows over an admin limit', '"rows"', async () =>
    data(await t.file('r.csv', 'a\n1\n2\n3\n4\n5\n'), 'json', [], {
      settings: { 'convert.data.maxRows': 3 },
    }),
  );
  await t.refuses('a cell too long for a sheet', '"cellChars"', async () =>
    data(await t.file('c.csv', `a,b\n${'x'.repeat(32_768)},1\n`), 'xlsx'),
  );
  await t.refuses('two hundred parts', '"outputFiles"', async () => {
    const source = await t.file(
      's.csv',
      `a\n${Array.from({ length: 200 }, (_, at) => String(at)).join('\n')}\n`,
    );
    return data(source, 'csv', [{ type: 'split', every: 1 }]);
  });

  // ---------------------------------------------------------------------------------------- broken, hostile
  const damaged = async (name) => {
    const bytes = await readFile(`${FIXTURES}/${name}`);
    return t.file(name, bytes.subarray(0, Math.floor(bytes.length / 2)));
  };
  for (const name of ['libreoffice.xlsx', 'libreoffice.ods', 'pandas-snappy.parquet']) {
    await t.refuses(`half of ${name}`, 'SOURCE_CORRUPT', async () =>
      data(await damaged(name), 'csv'),
    );
  }
  const bomb = 'bcdefghi'
    .split('')
    .map((key, at) => `${key}: &${key} [${Array(9).fill(`*${'abcdefgh'[at]}`).join(',')}]`);
  for (const [name, target, content, code] of [
    ['broken json', 'a.json', '{"a":1,}', 'SOURCE_CORRUPT'],
    ['broken yaml', 'a.yaml', 'a: [1, 2\nb: }', 'SOURCE_CORRUPT'],
    ['broken xml', 'a.xml', '<a><b></a>', 'SOURCE_CORRUPT'],
    ['broken toml', 'a.toml', 'a = = 1', 'SOURCE_CORRUPT'],
    ['a quote that never closes', 'a.csv', 'a,b\n"never closed,1\n2,3\n', 'SOURCE_CORRUPT'],
    ['an empty file', 'a.csv', ' \n \n', 'SOURCE_CORRUPT'],
    [
      'a picture named csv',
      'a.csv',
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0, 9]),
      'SOURCE_CORRUPT',
    ],
    ['a csv named xlsx', 'a.xlsx', 'a,b\n1,2\n', 'SOURCE_CORRUPT'],
    [
      'an XML entity that reads a file',
      'a.xml',
      '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>',
      'REFUSED_UNSAFE',
    ],
    ['a yaml tag', 'a.yaml', 'a: !!js/function "x"\n', 'REFUSED_UNSAFE'],
    [
      'a yaml alias bomb',
      'a.yaml',
      `a: &a [x,x,x,x,x,x,x,x,x]\n${bomb.join('\n')}\n`,
      'LIMIT_EXCEEDED',
    ],
    [
      'json 100,000 levels deep',
      'a.json',
      `${'['.repeat(100_000)}${']'.repeat(100_000)}`,
      'LIMIT_EXCEEDED',
    ],
  ]) {
    await t.refuses(name, code, async () => data(await t.file(target, content), 'csv'));
  }
  await t.refuses('no row matches', 'empty_result', () =>
    data(sales, 'csv', [filter(3, 'gt', 1e9)]),
  );
  await t.refuses('a column that is not there', '"column"', () => data(sales, 'csv', [sort(9)]));
  await t.refuses('sorting a workbook asks for the sheet', 'NEEDS_CONFIRM', async () =>
    data(await fixture('libreoffice.xlsx'), 'csv', [sort(1)]),
  );
  await t.refuses('merging tables with nothing in common asks', 'no_common_columns', async () =>
    data([await t.file('a.csv', 'a\n1\n'), await t.file('b.csv', 'z\n1\n')], 'csv', [
      { type: 'merge' },
    ]),
  );
  await t.refuses('data to docx is another engine', 'UNSUPPORTED_FORMAT', () =>
    data(people, 'docx'),
  );

  // ----------------------------------------------------------------------------------------------- compare
  const COMPARE = [{ type: 'compare' }];
  const diff = async (first, second, format, extra) =>
    (await t.job('compare', [first, second], format, COMPARE, extra))[0];
  const old = await t.file('old.csv', 'id,الاسم,price\n1,منى,19.99\n2,Omar,5.00\n3,Lina,7\n');
  const fresh = await t.file('new.csv', 'id,الاسم,price\n3,Lina,8\n1,منى,19.99\n4,Zed,1\n');
  await t.case('compare two csv files by key, as json', async () => {
    const { differences } = await parsed(await diff(old, fresh, 'json'));
    equal(differences.map((item) => item.kind).sort(), ['added', 'changed', 'removed']);
  });
  await t.case('compare a csv with its own copy in seven formats: no difference', async () => {
    for (const format of ['xlsx', 'ods', 'parquet', 'json', 'yaml', 'xml', 'tsv']) {
      const other = t.asInput(await one(people, format));
      equal((await parsed(await diff(people, other, 'json'))).differences, [], format);
    }
  });
  for (const format of ['docx', 'xlsx', 'html', 'md', 'txt', 'csv']) {
    await t.case(`compare report as ${format}, in Arabic and English`, async () => {
      for (const locale of ['ar', 'en']) {
        t.keep(await diff(old, fresh, format, { locale }), `compare-${locale}.${format}`);
      }
    });
  }
  await t.case('compare text files line by line', async () => {
    const first = await t.file('a.txt', 'one\nاثنان\nthree\n');
    const report = await text(
      await diff(first, await t.file('b.txt', 'one\nثلاثة\nthree\nfour\n'), 'txt'),
    );
    t.check(
      report.includes('ثلاثة') && report.includes('four') && !report.includes('three'),
      report,
    );
  });
  await t.case('compare two json trees by path', async () => {
    const first = await t.file('a.json', '{"a":{"b":1},"c":[1,2]}');
    const report = await parsed(
      await diff(first, await t.file('b.json', '{"c":[1,3],"a":{"b":1}}'), 'json'),
    );
    t.check(report.differences.length === 1, JSON.stringify(report));
    t.check(JSON.stringify(report.differences).includes('$.c[1]'), JSON.stringify(report));
  });
  await t.case(
    'two pdf files made from pictures of text have no text layer, and it says so',
    async () => {
      const outcome = await t
        .file(
          'p.svg',
          '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90"><rect width="90" height="90"/></svg>',
        )
        .then(async (svg) => t.asInput((await t.job('image', [svg], 'pdf'))[0]))
        .then((pdf) => diff(pdf, pdf, 'md'))
        .then(
          () => 'accepted',
          (error) => error.message,
        );
      t.check(outcome.includes('no_text_layer'), outcome);
    },
  );
  await t.case('identical files say so', async () => {
    const report = await text(await diff(old, old, 'md', { locale: 'en' }));
    t.check(/no differences/iu.test(report), report);
  });
  await t.refuses('comparing one file', 'two_files', () => t.job('compare', [old], 'md', COMPARE));
  await t.refuses('comparing past the difference limit', '"differences"', async () => {
    const fifty = (word) =>
      Array.from({ length: 50 }, (_, at) => `${word}${String(at)}`).join('\n');
    const inputs = [await t.file('a.txt', fifty('a')), await t.file('b.txt', fifty('b'))];
    return t.job('compare', inputs, 'txt', COMPARE, {
      settings: { 'convert.compare.maxDifferences': 10 },
    });
  });
  await t.refuses('comparing a damaged workbook', 'SOURCE_CORRUPT', async () =>
    t.job('compare', [old, await damaged('libreoffice.xlsx')], 'md', COMPARE),
  );
}
