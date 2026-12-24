import type { WorkbookCells } from '../../chat-messages/types/workbook-cells.types';
import type { EditQuestion, PlannedOperation } from '../types/file-route.types';
import { sheetNamed } from './workbook-cells.utility';

function writesTheSame(
  { sheet, cell: ref, value, formula }: PlannedOperation,
  { sheets, cut }: WorkbookCells,
): boolean {
  const cell = sheetNamed(sheets, sheet)?.cells.find((candidate) => candidate.ref === ref);
  if (cell === undefined) {
    return !cut && typeof formula !== 'string' && (value ?? '') === '';
  }
  const text = typeof formula === 'string' ? formula : String(value ?? '');
  return cell.formula === undefined
    ? typeof formula !== 'string' && text === cell.value
    : text.replace(/^=/u, '') === cell.formula;
}

/**
 * An edit that leaves the file as it is. Asked for bold, a model writes the same words once more: the
 * same file would come back as if it were done.
 */
export function isIdleEdit(
  operation: PlannedOperation,
  { cells, text }: Partial<EditQuestion>,
): boolean {
  const { kind, find, replace, anchor, text: written } = operation;
  if (kind === 'replace_text') {
    return typeof find === 'string' && find === replace;
  }
  if (kind === 'set_paragraph' && typeof anchor === 'string' && typeof written === 'string') {
    const lines = (text ?? '').split('\n').map((line) => line.trim());
    const meant = lines.filter((line) => line.startsWith(anchor.trim()));
    return meant.length > 0 && meant.every((line) => line === written.trim());
  }
  return kind === 'set_cell' && cells !== undefined && writesTheSame(operation, cells);
}
