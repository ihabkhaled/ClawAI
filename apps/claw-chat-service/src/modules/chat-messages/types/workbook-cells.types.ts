import type { z } from 'zod';

import type { workbookCellsSchema } from '../constants/workbook-cells.constants';

export type WorkbookCells = z.infer<typeof workbookCellsSchema>;
export type WorkbookSheet = WorkbookCells['sheets'][number];
