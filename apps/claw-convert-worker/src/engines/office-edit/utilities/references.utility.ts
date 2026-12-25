import { FileErrorCode } from '@claw/shared-types';
import type { Element } from '@xmldom/xmldom';

import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { SheetArea } from '../types/office-edit.types';

function unsupported(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.UNSUPPORTED_SOURCE, EditReason.UNSUPPORTED_STRUCTURE);
}

export function columnNumber(letters: string): number {
  let column = 0;
  for (const letter of letters) {
    column = column * 26 + (letter.charCodeAt(0) - 64);
  }
  return column;
}

export function columnLetters(column: number): string {
  let rest = column;
  let letters = '';
  while (rest > 0) {
    const digit = (rest - 1) % 26;
    letters = `${String.fromCharCode(65 + digit)}${letters}`;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
}

export function columnOf(cell: Element): number {
  const letters = /^([A-Z]{1,3})\d+$/u.exec(cell.getAttribute('r') ?? '')?.[1];
  if (letters === undefined) {
    throw unsupported();
  }
  return columnNumber(letters);
}

/** `$A$1:$B$9` or `C4` as numbers. */
export function areaOf(reference: string): SheetArea {
  const corners = reference.split(':').map((corner) => {
    const [, letters = '', digits = ''] = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/u.exec(corner) ?? [];
    return { column: columnNumber(letters), row: Number(digits) };
  });
  const [from, to = from] = corners;
  if (from === undefined || to === undefined || from.row < 1 || to.row < 1) {
    throw unsupported();
  }
  return { left: from.column, right: to.column, top: from.row, bottom: to.row };
}

export function holds(area: SheetArea, column: number, row: number): boolean {
  return column >= area.left && column <= area.right && row >= area.top && row <= area.bottom;
}
