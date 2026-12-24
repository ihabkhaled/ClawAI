import { FileErrorCode } from '@claw/shared-types';

import { OFFICE_RELATIONSHIP_NAMESPACE } from '../constants/office-edit.constants';
import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage, SheetRef } from '../types/office-edit.types';
import { relationshipsOf } from './relationships.utility';
import { elements, readPart } from './xml.utility';

/** The worksheets in tab order, followed through the relationships. Chart sheets hold no cells. */
export function sheetsOf(pack: OfficePackage): SheetRef[] {
  const targets = new Map(
    relationshipsOf(pack, 'xl/workbook.xml').map((target) => [target.id, target.part]),
  );
  return elements(readPart(pack, 'xl/workbook.xml'), 'sheet').flatMap((sheet) => {
    const part = targets.get(sheet.getAttributeNS(OFFICE_RELATIONSHIP_NAMESPACE, 'id') ?? '');
    const isWorksheet = part?.startsWith('xl/worksheets/') === true && pack.has(part);
    return isWorksheet ? [{ name: sheet.getAttribute('name') ?? '', part }] : [];
  });
}

/** The sheet asked for by name, else the first tab. */
export function pickSheet(pack: OfficePackage, name: string | undefined): SheetRef {
  const sheets = sheetsOf(pack);
  const sheet =
    name === undefined
      ? sheets[0]
      : sheets.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
  if (sheet === undefined) {
    throw new OfficeEditError(FileErrorCode.CONVERSION_FAILED, EditReason.TARGET_NOT_FOUND);
  }
  return sheet;
}
