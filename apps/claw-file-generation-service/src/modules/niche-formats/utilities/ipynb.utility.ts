import type { z } from 'zod';

import { NicheNote } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import { notebookFileSchema, type notebookSpecSchema } from '../schemas/niche-spec.schemas';
import type { NicheBuild } from '../types/niche.types';
import { assertCount, cleanText } from './text.utility';

/** nbformat 4.5. Never executed: code cells have no outputs and no execution count. */
export function buildNotebook(
  spec: z.infer<typeof notebookSpecSchema>,
  maxCells: number,
): NicheBuild {
  assertCount(spec.cells.length, maxCells);
  const cells = spec.cells.map((cell, index) => ({
    id: `cell-${String(index + 1)}`,
    cell_type: cell.type,
    metadata: {},
    // Each line keeps its newline, as Jupyter writes it.
    source: cleanText(cell.source).split(/(?<=\n)/u),
    ...(cell.type === 'code' ? { outputs: [], execution_count: null } : {}),
  }));
  const notebook = {
    cells,
    metadata: {
      // Without a kernel Jupyter asks for one before the first cell runs.
      ...(spec.language.toLowerCase() === 'python'
        ? { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' } }
        : {}),
      language_info: { name: spec.language },
    },
    nbformat: 4,
    nbformat_minor: 5,
  };
  const bytes = Buffer.from(`${JSON.stringify(notebook, null, 1)}\n`, 'utf8');
  const reread = notebookFileSchema.safeParse(JSON.parse(bytes.toString('utf8')));
  if (!reread.success || reread.data.cells.length !== spec.cells.length) {
    throw NicheError.verify('notebook');
  }
  return { bytes, notes: [NicheNote.NOTEBOOK_NOT_RUN] };
}
