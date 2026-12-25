import { FileErrorCode, FileFormat } from '@claw/shared-types';
import type { Element } from '@xmldom/xmldom';

import { OfficeEditError } from '../errors/office-edit.error';
import type { EditOp, OfficePackage } from '../types/office-edit.types';
import { pickSheet, sheetsOf } from './sheet-list.utility';
import { elements, readPart } from './xml.utility';

/** An editing lock counts when it has a password: without one Office itself lifts it for anybody. */
function hasPassword(node: Element): boolean {
  return ['password', 'hashValue', 'hash', 'hashData', 'w:hashValue', 'w:hash'].some(
    (name) => (node.getAttribute(name) ?? '') !== '',
  );
}

function isLocked(pack: OfficePackage, part: string, localName: string): boolean {
  return pack.has(part) && elements(readPart(pack, part), localName).some(hasPassword);
}

/** The parts whose lock this operation would break. */
function lockedParts(pack: OfficePackage, format: FileFormat, op: EditOp | null): string[] {
  if (format === FileFormat.DOCX) {
    return isLocked(pack, 'word/settings.xml', 'documentProtection') ? ['word/settings.xml'] : [];
  }
  if (format === FileFormat.PPTX) {
    const part = 'ppt/presentation.xml';
    return isLocked(pack, part, 'modifyVerifier') ? [part] : [];
  }
  const sheets = op !== null && 'sheet' in op ? [pickSheet(pack, op.sheet)] : sheetsOf(pack);
  return sheets.map(({ part }) => part).filter((part) => isLocked(pack, part, 'sheetProtection'));
}

/** Somebody locked this against changes with a password we were not given: it stays as it is. */
export function assertUnlocked(pack: OfficePackage, format: FileFormat, op: EditOp | null): void {
  if (lockedParts(pack, format, op).length > 0) {
    throw new OfficeEditError(FileErrorCode.PROTECTED_CONTENT, null);
  }
}
