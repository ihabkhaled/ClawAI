import type { Document } from '@xmldom/xmldom';

import type { OfficePackage } from '../types/office-edit.types';
import { relationshipsOf } from '../utilities/relationships.utility';
import { sheetsOf } from '../utilities/sheet-list.utility';
import { children, elements, readPart, rootOf } from '../utilities/xml.utility';
import { MAX_FORMULA_TEXT, STEPS_PER_LOOK } from './calculate.constants';
import type {
  Budget,
  CalculationLimits,
  ParsedFormula,
  SheetCells,
  Workbook,
} from './calculate.types';
import { OutOfBudget } from './operands';
import { parseFormula } from './parse-formula.utility';
import { readCells, readSharedTexts } from './workbook-cells.utility';

/** One allowance for everything that is worked out in a job. */
export function budgetOf(limits: CalculationLimits): Budget {
  const end = Date.now() + limits.maxCalculationMs;
  let steps = 0;
  let looks = 0;
  let bytesRead = 0;
  return {
    tick: (more) => {
      steps += more;
      if (steps / STEPS_PER_LOOK >= looks) {
        looks = steps / STEPS_PER_LOOK + 1;
        if (Date.now() > end) {
          throw new OutOfBudget();
        }
      }
    },
    canRead: (bytes) => {
      bytesRead += bytes;
      return bytesRead <= limits.maxCalculationBytes;
    },
  };
}

/** Remembers an answer per question; `null` stands for "cannot be told". */
function remembered<Key, Answer>(answer: (key: Key) => Answer): (key: Key) => Answer | null {
  const known = new Map<Key, Answer | null>();
  return (key) => {
    let found = known.get(key);
    if (found === undefined) {
      try {
        found = answer(key);
      } catch (error: unknown) {
        if (error instanceof OutOfBudget) {
          throw error;
        }
        found = null;
      }
      known.set(key, found);
    }
    return found;
  };
}

/**
 * Reads the sheets of one job. The workbook before the edit and after it share most of their parts, and
 * each is read once.
 */
export function sheetReader(
  budget: Budget,
): (name: string, bytes: Buffer, sharedTexts: Buffer | undefined) => SheetCells {
  const texts = new Map<Buffer, (string | undefined)[]>();
  const sheets = new Map<Buffer, { sharedTexts: Buffer | undefined; cells: SheetCells }>();
  const spend = (bytes: Buffer): void => {
    if (!budget.canRead(bytes.length)) {
      throw new OutOfBudget();
    }
  };
  const textsIn = (bytes: Buffer): (string | undefined)[] => {
    const known = texts.get(bytes);
    if (known !== undefined) {
      return known;
    }
    spend(bytes);
    const read = readSharedTexts(bytes, budget.tick);
    texts.set(bytes, read);
    return read;
  };
  return (name, bytes, sharedTexts) => {
    const known = sheets.get(bytes);
    if (known !== undefined && known.sharedTexts === sharedTexts) {
      return known.cells;
    }
    spend(bytes);
    const shared = sharedTexts === undefined ? [] : textsIn(sharedTexts);
    const cells = readCells(bytes, name, shared, budget.tick);
    sheets.set(bytes, { sharedTexts, cells });
    return cells;
  };
}

/** Reads each different formula once, for the workbook before the edit and after it. */
export function formulaReader(budget: Budget): Workbook['parsed'] {
  let characters = 0;
  return remembered((text: string) => {
    budget.tick(text.length);
    characters += text.length;
    if (characters > MAX_FORMULA_TEXT) {
      throw new OutOfBudget();
    }
    return parseFormula(text);
  });
}

function isOn(value: string | null | undefined, usual: boolean): boolean {
  return value === null || value === undefined || value === ''
    ? usual
    : value === '1' || value === 'true';
}

/** What stands for the names of a workbook. One that holds for a single sheet only is left out. */
function namesOf(workbook: Document): Map<string, string | null> {
  const names = new Map<string, string | null>();
  for (const node of elements(workbook, 'definedName')) {
    const name = (node.getAttribute('name') ?? '').toLowerCase();
    const isPlain =
      !node.getAttribute('localSheetId') && !isOn(node.getAttribute('function'), false);
    names.set(name, isPlain && !names.has(name) ? node.textContent : null);
  }
  return names;
}

/** A name with a fixed place or value. `Sales!A1` without marks moves with the cell that uses it. */
function isFixed(formula: ParsedFormula): boolean {
  return (
    formula.names.length === 0 &&
    !formula.isVolatile &&
    formula.areas.every(
      ({ sheet, from, to }) =>
        sheet !== null &&
        [from, to].every(({ isColumnFixed, isRowFixed }) => isColumnFixed && isRowFixed),
    )
  );
}

export function openWorkbook(
  pack: OfficePackage,
  budget: Budget,
  read: ReturnType<typeof sheetReader>,
  parsed: Workbook['parsed'],
): Workbook {
  const document = readPart(pack, 'xl/workbook.xml');
  const calculation = children(rootOf(document), 'calcPr')[0];
  const flag = (name: string, usual: boolean): boolean =>
    isOn(calculation?.getAttribute(name), usual);
  const mode = calculation?.getAttribute('calcMode') ?? '';
  const parts = new Map(sheetsOf(pack).map(({ name, part }) => [name.toLowerCase(), part]));
  const texts = relationshipsOf(pack, 'xl/workbook.xml').find(({ type }) =>
    type.endsWith('/sharedStrings'),
  );
  const names = namesOf(document);
  return {
    budget,
    isUsual: ['', 'auto'].includes(mode) && flag('fullPrecision', true),
    // "Work everything out when you open this": libraries save such files with a 0 in every formula. Our own
    // edits ask for it too, and say that they did not finish.
    isTrusted:
      !flag('forceFullCalc', false) &&
      (!flag('fullCalcOnLoad', false) || !flag('calcCompleted', true)),
    sheet: remembered((name: string) => {
      const part = pack.get(parts.get(name) ?? '');
      return part === undefined ? null : read(name, part, texts && pack.get(texts.part));
    }),
    parsed,
    named: remembered((name: string) => {
      const formula = parsed(names.get(name) ?? '');
      return formula !== null && isFixed(formula) ? formula : null;
    }),
  };
}
