import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { CELL_SHOWN_CHARS, CELLS_SHOWN } from '../constants/office-edit-plan.constants';
import type { EditPlan, PlannedOperation } from '../types/file-route.types';
import { routeText } from './file-route-reply.utility';

/** Shown as code, so nothing in a cell can become a link or a heading in the chat. */
function asCode(text: string): string {
  const plain = text.replaceAll(/[`\s]+/gu, ' ').trim();
  const letters = [...plain];
  const cut = letters.length > CELL_SHOWN_CHARS;
  return `\`${letters.slice(0, CELL_SHOWN_CHARS).join('')}${cut ? '…' : ''}\``;
}

function shown({ kind, cell, value, formula, rows }: PlannedOperation): string[] {
  if (kind === 'append_rows' && Array.isArray(rows)) {
    return rows.map((row: unknown) => asCode(`+ ${Array.isArray(row) ? row.join(', ') : ''}`));
  }
  if (kind !== 'set_cell') {
    return [];
  }
  const text = typeof formula === 'string' ? formula.replace(/^=/u, '') : JSON.stringify(value);
  return [asCode(`${String(cell)} = ${text}`)];
}

/** "Changes: B7 = 250, B8 = SUM(B4:B7)": a cell nobody meant is seen at once, not weeks later. */
export function changedCells(plan: EditPlan | null, locale: ConfirmationLocale): string[] {
  if (plan?.kind !== 'OFFICE') {
    return [];
  }
  const { operations } = JSON.parse(plan.content) as { operations: PlannedOperation[] };
  const removed = (plan.removed ?? []).map(({ line, words }) =>
    asCode(`− ${words === '' ? String(line) : words}`),
  );
  const cells = [...removed, ...operations.flatMap(shown)];
  const more = cells.length > CELLS_SHOWN ? [`+${String(cells.length - CELLS_SHOWN)}`] : [];
  return cells.length === 0
    ? []
    : [
        routeText('changes', locale, {
          what: [...cells.slice(0, CELLS_SHOWN), ...more].join(', '),
        }),
      ];
}
