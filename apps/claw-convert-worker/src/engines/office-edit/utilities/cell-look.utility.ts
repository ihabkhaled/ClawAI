import type { Element } from '@xmldom/xmldom';

import {
  DATE_FORMAT_IDS,
  NUMBER_TEXT,
  TEXT_FORMAT_ID,
  TYPED_DATE,
} from '../constants/office-edit.constants';
import type { CellValue, OfficePackage } from '../types/office-edit.types';
import { relationshipsOf } from './relationships.utility';
import { children, elements, readPart } from './xml.utility';

/** The number format id of every cell style, and the codes the workbook adds itself. */
function formatsOf(pack: OfficePackage): { ids: number[]; codes: Map<number, string> } {
  const styles = relationshipsOf(pack, 'xl/workbook.xml').find(({ type, part }) => {
    return type.endsWith('/styles') && pack.has(part);
  });
  if (styles === undefined) {
    return { ids: [], codes: new Map() };
  }
  const document = readPart(pack, styles.part);
  const looks = elements(document, 'cellXfs').flatMap((list) => children(list, 'xf'));
  return {
    ids: looks.map((look) => Number(look.getAttribute('numFmtId'))),
    codes: new Map(
      elements(document, 'numFmt').map((node) => [
        Number(node.getAttribute('numFmtId')),
        node.getAttribute('formatCode') ?? '',
      ]),
    ),
  };
}

/** Whether a number format shows a day: `yyyy-mm-dd`, but not `"day" 0` or `[Red]0`. */
function showsDate(code: string): boolean {
  const letters = code.replaceAll(/"[^"]*"|\\.|\[[^\]]*\]/gu, '');
  return /[dy]/iu.test(letters);
}

/** `2027-01-05`, with a time if there is one, as the number Excel stores; null when it is no day. */
function dayNumber(text: string, isFrom1904: boolean): number | null {
  if (!TYPED_DATE.test(text)) {
    return null;
  }
  const clock = text.length > 10 ? text.slice(11).padEnd(8, ':00') : '00:00:00';
  const time = Date.parse(`${text.slice(0, 10)}T${clock}Z`);
  // 30 February is read as 2 March, or not at all.
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text.slice(0, 10)) {
    return null;
  }
  // invariant(unit): milliseconds of a day
  const days = (time - Date.UTC(1899, 11, 30)) / 86_400_000;
  // invariant(wire): Excel counts a 29 February 1900 that never was, and the days from 1904 on a Mac
  return days < 61 ? null : days - (isFrom1904 ? 1462 : 0);
}

/**
 * What a text typed into a cell means there: a date in a date cell is a date, digits in place of a
 * number are a number. As text both would quietly drop out of every sum and sort.
 */
export function cellReader(
  pack: OfficePackage,
): (value: CellValue, like: Element | undefined) => CellValue {
  const { ids, codes } = formatsOf(pack);
  const properties = elements(readPart(pack, 'xl/workbook.xml'), 'workbookPr')[0];
  const isFrom1904 = ['1', 'true'].includes(properties?.getAttribute('date1904') ?? '');
  return (value, like) => {
    if (typeof value !== 'string' || like === undefined) {
      return value;
    }
    const id = ids.at(Number(like.getAttribute('s'))) ?? 0;
    if (DATE_FORMAT_IDS.has(id) || showsDate(codes.get(id) ?? '')) {
      return dayNumber(value.trim(), isFrom1904) ?? value;
    }
    const isNumber =
      ['', 'n'].includes(like.getAttribute('t') ?? '') && children(like, 'v').length > 0;
    return isNumber && id !== TEXT_FORMAT_ID && NUMBER_TEXT.test(value) ? Number(value) : value;
  };
}
