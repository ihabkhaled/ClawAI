import { FileFormat } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { buildOfficeEditPrompt, parseOfficeEditPlan } from '../utilities/office-edit-plan.utility';
import { changedCells } from '../utilities/changed-cells.utility';
import { workbookText } from '../utilities/workbook-cells.utility';

const planned = (operations: object[]): unknown => {
  const plan = parseOfficeEditPlan(JSON.stringify({ operations }));
  return plan?.kind === 'OFFICE' ? JSON.parse(plan.content).operations : plan;
};
const cell = (rest: object): object => ({ kind: 'set_cell', cell: 'B4', ...rest });

describe('the plan of an Office edit', () => {
  it('tells the date, so "next month" has a meaning', () => {
    const prompt = buildOfficeEditPrompt({
      request: 'add a column for next month',
      format: FileFormat.XLSX,
      target: FileFormat.XLSX,
      others: [],
      text: 'Item,January',
      maxChars: 1000,
    });
    expect(prompt).toContain(new Date().toISOString().slice(0, 10));
  });

  it('turns an empty cell written as null into one the engine takes', () => {
    expect(planned([cell({ value: null })])).toEqual([cell({ value: '' })]);
    expect(planned([cell({ value: null, formula: '=B2' })])).toEqual([cell({ formula: '=B2' })]);
    expect(planned([{ kind: 'append_rows', rows: [['Internet', null, 5]] }])).toEqual([
      { kind: 'append_rows', rows: [['Internet', '', 5]] },
    ]);
  });

  it('sends the engine only the keys it knows, and names a cell without a kind', () => {
    const { kind: _left, ...unnamed } = cell({ value: 5, cell_type: 'number', note: null }) as {
      kind: string;
    };
    expect(planned([unnamed])).toEqual([cell({ value: 5 })]);
    expect(planned([{ sheet: 'x', value: 5 }])).toBeNull();
  });

  it('makes a plain sum a formula, and leaves every other text a text', () => {
    for (const formula of ['=B4-C4', '=SUM(B2:B3)', '=SUM($B$2:$B$9)*1.14', '=(B2+C2)/2']) {
      const place = { cell: 'D9' };
      expect(planned([cell({ ...place, value: formula })])).toEqual([cell({ ...place, formula })]);
    }
    for (const value of [
      '=HYPERLINK("http://a.example","x")',
      "=cmd|'/c calc'!A1",
      '=WEBSERVICE(A1)',
      '= note',
      0,
      false,
    ]) {
      expect(planned([cell({ value })])).toEqual([cell({ value })]);
    }
  });

  it('reads a long run of cell names at once', () => {
    const started = Date.now();
    expect(planned([cell({ value: `=${'A11'.repeat(20_000)}!` })])).not.toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('refuses a formula in an appended row, which would stand there as text', () => {
    expect(planned([{ kind: 'append_rows', rows: [['Total', '=SUM(B2:B3)']] }])).toBeNull();
    expect(planned([{ kind: 'append_rows', rows: [['Total', '= about 5']] }])).not.toBeNull();
  });

  it('refuses a total that counts itself', () => {
    const total = (formula: string): unknown => planned([cell({ cell: 'B8', formula })]);
    for (const formula of ['=SUM(B4:B9)', '=SUM(A1:C8)', '=B8+1', 'SUM($B$4:$B$8)']) {
      expect(total(formula)).toBeNull();
    }
    for (const formula of ['=SUM(B4:B7)', '=SUM(C4:C9)', '=Notes!B8+1', '=B80']) {
      expect(total(formula)).not.toBeNull();
    }
    expect(planned([cell({ cell: 'B8', value: '=SUM(B4:B9)' })])).toBeNull();
    expect(planned([cell({ cell: 'B8', value: 'see B8' })])).not.toBeNull();
  });

  it('leaves other operations as they are and an empty plan no plan', () => {
    const words = { kind: 'replace_text', find: 'a', replace: 'b' };
    expect(planned([words])).toEqual([words]);
    expect(planned([])).toBeNull();
  });

  describe('of a workbook whose cells are known', () => {
    // Row 3 is blank and column B is missing in row 4: the plain text would shift both.
    const cells = {
      sheets: [
        {
          name: 'Costs',
          cells: [
            { ref: 'A1', value: 'Item' },
            { ref: 'B1', value: 'January' },
            { ref: 'A2', value: 'Rent' },
            { ref: 'B2', value: '1500' },
            { ref: 'A4', value: 'Total' },
            { ref: 'C4', value: '1500', formula: 'SUM(B2:B3)' },
          ],
        },
        { name: 'Notes', cells: [] },
      ],
      cut: false,
    };
    const checked = (operation: object, known = cells, request = ''): unknown =>
      parseOfficeEditPlan(JSON.stringify({ operations: [operation].flat() }), {
        cells: known,
        request,
      });

    it('shows real addresses and the first free places', () => {
      const prompt = buildOfficeEditPrompt({
        request: 'x',
        format: FileFormat.XLSX,
        target: FileFormat.XLSX,
        others: [],
        text: '',
        cells,
        maxChars: 1000,
      });
      expect(prompt).toContain('# Sheet "Costs" (first free column: D, first free row: 5)');
      expect(prompt).toContain('A4="Total" | C4="1500" (formula =SUM(B2:B3))');
      expect(prompt).toContain('# Sheet "Notes" (first free column: A, first free row: 1)');
    });

    it('takes a change that knows what it changes, and keeps the check to itself', () => {
      const plan = checked(cell({ cell: 'B2', value: 1600, was: 1500 }));
      expect(plan).toEqual({
        kind: 'OFFICE',
        content: JSON.stringify({ operations: [{ kind: 'set_cell', cell: 'B2', value: 1600 }] }),
      });
      expect(checked(cell({ cell: 'C1', value: 'February' }))).not.toBeNull();
      expect(checked(cell({ cell: 'C4', value: 1, was: '=SUM(B2:B3)' }))).not.toBeNull();
      expect(checked(cell({ sheet: 'notes', cell: 'A1', value: 'x', was: '' }))).not.toBeNull();
    });

    it('refuses to write over a cell it miscounted, on a sheet that is not there, or out of sight', () => {
      expect(checked(cell({ cell: 'B1', value: 'February' }))).toBeNull();
      expect(checked(cell({ cell: 'B1', value: 'February', was: '' }))).toBeNull();
      expect(checked(cell({ cell: 'B3', value: 1600, was: '1500' }))).toBeNull();
      expect(checked(cell({ sheet: 'Other', cell: 'A9', value: 1, was: '' }))).toBeNull();
      const cut = { ...cells, cut: true };
      expect(checked(cell({ cell: 'A900', value: 1, was: '' }), cut)).toBeNull();
    });

    it('refuses an amount in an empty row that nothing names, unless the person named the cell', () => {
      const loose = cell({ cell: 'B3', value: 90, was: '' });
      expect(checked(loose, cells, 'change Travel to 90')).toBeNull();
      expect(checked(loose, cells, 'put 90 in b3')).not.toBeNull();
      expect(checked([cell({ cell: 'A3', value: 'Travel' }), loose])).not.toBeNull();
      expect(checked(cell({ cell: 'A5', value: 90 }))).not.toBeNull();
    });

    it('refuses a plan that changes nothing, and drops the idle part of another', () => {
      const same = cell({ cell: 'A4', value: 'Total', was: 'Total' });
      const total = cell({ cell: 'C4', formula: '=SUM(B2:B3)', was: '1500' });
      const blank = cell({ cell: 'D9', value: '', was: '' });
      expect(
        checked([same, total, blank, cell({ cell: 'B2', value: 1500, was: '1500' })]),
      ).toBeNull();
      const rent = cell({ cell: 'B2', value: 1600 });
      expect(checked([same, { ...rent, was: '1500' }])).toEqual({
        kind: 'OFFICE',
        content: JSON.stringify({ operations: [rent] }),
      });
      // A total turned into its value is a change.
      expect(checked(cell({ cell: 'C4', value: 1500, was: '1500' }))).not.toBeNull();
      const text = 'Offer\nDear Sara,\nDear Sara, again';
      const read = (operation: object): unknown =>
        parseOfficeEditPlan(JSON.stringify({ operations: [operation] }), { text });
      const paragraph = { kind: 'set_paragraph', anchor: 'Offer' };
      expect(read({ ...paragraph, text: 'Offer' })).toBeNull();
      expect(read({ ...paragraph, text: 'Our offer' })).not.toBeNull();
      expect(read({ ...paragraph, anchor: 'Dear Sara', text: 'Dear Sara,' })).not.toBeNull();
      expect(read({ kind: 'replace_text', find: 'Offer', replace: 'Offer' })).toBeNull();
      expect(read({ kind: 'delete_paragraph', anchor: 'Offer' })).not.toBeNull();
    });

    describe('that loses rows or columns', () => {
      const rows = (...lines: number[]) => ({ kind: 'delete_rows', rows: lines, same: true });

      it('deletes a row that holds what the plan says, and tells what stood there', () => {
        expect(checked({ ...rows(2), was: ['Rent'] })).toEqual({
          kind: 'OFFICE',
          content: JSON.stringify({
            operations: [{ kind: 'delete_rows', sheet: 'Costs', rows: [2] }],
          }),
          removed: [{ line: 2, words: 'Rent, 1500' }],
        });
        expect(
          checked({ kind: 'delete_columns', columns: ['B'], was: 'January', same: true }),
        ).toMatchObject({
          removed: [{ line: 'B', words: 'January, 1500' }],
        });
        expect(checked({ ...rows(3), was: [''] })).not.toBeNull();
      });

      it('refuses a row it miscounted, did not name, or cannot see', () => {
        expect(checked({ ...rows(1), was: ['Rent'] })).toBeNull();
        expect(checked({ ...rows(2, 4), was: ['Rent'] })).toBeNull();
        expect(checked(rows(2))).toBeNull();
        expect(checked({ ...rows(2), was: 'Rent', same: false })).toBeNull();
        expect(checked({ ...rows(2), was: 'Rent', same: undefined })).toBeNull();
        expect(checked({ ...rows(900), was: [''] }, { ...cells, cut: true })).toBeNull();
        expect(checked({ ...rows(2), sheet: 'Other', was: ['Rent'] })).toBeNull();
        const blind = { operations: [{ ...rows(2), was: ['Rent'] }] };
        expect(parseOfficeEditPlan(JSON.stringify(blind))).toBeNull();
      });

      it('deletes last and at once, for every place is the one from before', () => {
        const plan = checked([
          { ...rows(2), was: ['Rent'] },
          cell({ cell: 'B1', value: 'February', was: 'January' }),
          { ...rows(4), was: ['Total'] },
        ]) as { content: string };
        expect(JSON.parse(plan.content).operations).toEqual([
          cell({ cell: 'B1', value: 'February' }),
          { kind: 'delete_rows', sheet: 'Costs', rows: [2, 4] },
        ]);
      });
    });

    describe('with a total', () => {
      const sheet = (...filled: [string, string, string?][]): typeof cells =>
        ({
          sheets: [
            {
              name: 'Costs',
              cells: filled.map(([ref, value, formula]) => ({
                ref,
                value,
                ...(formula === undefined ? {} : { formula }),
              })),
            },
          ],
          cut: false,
        }) as typeof cells;
      // Rows 5 and 7 are blank; the total stands in row 8.
      const costs = sheet(
        ['A4', 'Rent'],
        ['B4', '1500'],
        ['A6', 'Power'],
        ['B6', '320'],
        ['A8', 'Total'],
        ['B8', '1820', 'SUM(B4:B6)'],
      );
      const row = (at: number, value: unknown = 90): object[] => [
        cell({ cell: `A${String(at)}`, value: 'Water' }),
        cell({ cell: `B${String(at)}`, value }),
      ];
      const made = (operations: object[], known = costs): unknown[] => {
        const plan = checked(operations, known) as { content: string } | null;
        return plan === null ? [] : JSON.parse(plan.content).operations;
      };
      const total = (formula: string): object => cell({ sheet: 'Costs', cell: 'B8', formula });

      it('counts the new row in it when the model forgot', () => {
        expect(made(row(7))).toEqual([...row(7), total('=SUM(B4:B7)')]);
        expect(made(row(5))).toEqual(row(5));
      });

      it('mends a total the model wrote too short, by either key', () => {
        for (const key of ['formula', 'value']) {
          const short = cell({ cell: 'B8', [key]: '=SUM(B4:B6)', was: '=SUM(B4:B6)' });
          expect(made([...row(7), short])).toEqual([...row(7), total('=SUM(B4:B7)')]);
        }
      });

      it('keeps the total when it was moved down for the new row', () => {
        const tight = sheet(
          ['A2', 'Rent'],
          ['B2', '5'],
          ['A3', 'Total'],
          ['B3', '5', 'SUM($B$2:$B$2)'],
        );
        const moved = [
          cell({ cell: 'A3', value: 'Water', was: 'Total' }),
          cell({ cell: 'B3', value: 90, was: '5' }),
          cell({ cell: 'A4', value: 'Total' }),
          cell({ cell: 'B4', formula: '=SUM($B$2:$B$2)' }),
        ];
        expect(made(moved, tight).at(-1)).toEqual(cell({ cell: 'B4', formula: '=SUM($B$2:$B$3)' }));
      });

      it('leaves out what was left out on purpose, words, and other columns', () => {
        const apart = sheet(['B4', '1'], ['B6', '7'], ['B8', '1', 'SUM(B4:B4)']);
        expect(made(row(7), apart)).toEqual(row(7));
        expect(made(row(7, 'soon'))).toEqual(row(7, 'soon'));
        const other = cell({ cell: 'C7', value: 9 });
        const named = cell({ cell: 'A7', value: 'Water' });
        expect(made([named, other])).toEqual([named, other]);
        const mixed = sheet(['B4', '1'], ['B8', '1', 'SUM(B4:B6)+10']);
        expect(made(row(7), mixed)).toEqual(row(7));
      });
    });

    it('names each changed cell as code, and how many more there are', () => {
      const said = (operations: object[]): string[] =>
        changedCells({ kind: 'OFFICE', content: JSON.stringify({ operations }) }, 'en');
      expect(said([cell({ value: 90 }), cell({ cell: 'B8', formula: '=SUM(B4:B7)' })])).toEqual([
        'Changes: `B4 = 90`, `B8 = SUM(B4:B7)`.',
      ]);
      expect(said([{ kind: 'append_rows', rows: [['Tea', 5]] }])).toEqual(['Changes: `+ Tea, 5`.']);
      expect(said([cell({ value: '`[a](http://a.example)`\n# b' })])).toEqual([
        'Changes: `B4 = " [a](http://a.example) \\n# b"`.',
      ]);
      expect(said([cell({ value: 'x'.repeat(90) })])[0]).toContain('…`.');
      expect(said(Array.from({ length: 9 }, () => cell({ value: 1 })))[0]).toContain(', +3.');
      expect(said([{ kind: 'replace_text', find: 'a', replace: 'b' }])).toEqual([]);
      const gone = {
        kind: 'OFFICE' as const,
        content: '{"operations":[]}',
        removed: [
          { line: 6, words: 'Tea, 5' },
          { line: 7, words: '' },
        ],
      };
      expect(changedCells(gone, 'en')).toEqual(['Changes: `− Tea, 5`, `− 7`.']);
      expect(changedCells(null, 'en')).toEqual([]);
    });

    it('says when a long workbook is not shown whole', () => {
      const shown = workbookText(cells, 80);
      expect(shown.split('\n').at(-1)).toBe('[The workbook is longer than this]');
      expect(shown).not.toContain('A4');
    });
  });
});
