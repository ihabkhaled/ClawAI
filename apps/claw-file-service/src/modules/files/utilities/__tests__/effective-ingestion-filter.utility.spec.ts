// The list filter must select exactly the rows the list SHOWS with that status.
// Proven by evaluating the generated Prisma condition with SQL three-valued
// logic (NULL-aware, so the `NOT (text LIKE …)` trap is caught) against every
// combination of the columns the mapping reads, and comparing with
// `resolveEffectiveIngestionStatus` under the owner-facing ceiling.

import { describe, expect, it } from 'vitest';

import { FileIngestionStatus } from '../../../../generated/prisma';
import { OWNER_PLACEHOLDER_PROCESSING_CEILING_MS } from '../../constants/effective-ingestion.constants';
import { type EffectiveIngestionRow } from '../../types/effective-ingestion.types';
import { effectiveIngestionStatusWhere } from '../effective-ingestion-filter.utility';
import { resolveEffectiveIngestionStatus } from '../effective-ingestion.utility';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = Date.parse('2026-09-25T12:00:00Z');
const CUTOFF = NOW - OWNER_PLACEHOLDER_PROCESSING_CEILING_MS;

type TextFilter = string | { startsWith?: string; not?: null } | null | undefined;
type DateBounds = { gte?: unknown; lt?: unknown } | undefined;
/** The condition as the test double records it. */
type Where = {
  ingestionStatus?: string;
  mimeType?: string | { startsWith?: string };
  extractedText?: TextFilter;
  extractionError?: TextFilter;
  updatedAt?: DateBounds;
  AND?: Where | Where[];
  OR?: Where[];
  NOT?: Where | Where[];
};

/** The condition a query would carry for this status filter. */
async function whereFor(status: FileIngestionStatus): Promise<Where> {
  let recorded: Where = {};
  const prisma = prismaDouble({
    file: {
      findMany: (args: { where: Where }) => {
        recorded = args.where;
        return [];
      },
    },
  });
  await prisma.orm.public.File.where(effectiveIngestionStatusWhere(status, NOW)).all();
  return recorded;
}

const and3 = (values: (boolean | null)[]): boolean | null => {
  if (values.includes(false)) {
    return false;
  }
  return values.includes(null) ? null : true;
};
const or3 = (values: (boolean | null)[]): boolean | null => {
  if (values.includes(true)) {
    return true;
  }
  return values.includes(null) ? null : false;
};
const not3 = (value: boolean | null): boolean | null => (value === null ? null : !value);
const toList = (input: Where | Where[] | undefined): Where[] => {
  if (input === undefined) {
    return [];
  }
  return Array.isArray(input) ? input : [input];
};

/** `column LIKE 'prefix%'`, NULL when the column is NULL. */
const like = (column: string | null, prefix: unknown): boolean | null => {
  if (column === null) {
    return null;
  }
  return typeof prefix === 'string' ? column.startsWith(prefix) : true;
};

const nullableText = (filter: TextFilter, column: string | null): boolean | null => {
  if (filter === undefined) {
    return true;
  }
  if (filter === null) {
    return column === null;
  }
  if (typeof filter === 'string') {
    return column === null ? null : column === filter;
  }
  return filter.not === null ? column !== null : like(column, filter.startsWith);
};

const dateFilter = (filter: DateBounds, column: Date): boolean => {
  if (filter === undefined) {
    return true;
  }
  const at = column.getTime();
  const gte = filter.gte instanceof Date ? at >= filter.gte.getTime() : true;
  const lt = filter.lt instanceof Date ? at < filter.lt.getTime() : true;
  return gte && lt;
};

function evaluate(where: Where, row: EffectiveIngestionRow): boolean | null {
  const status = where.ingestionStatus;
  const mime = where.mimeType;
  return and3([
    status === undefined || typeof status === 'string'
      ? (status ?? row.ingestionStatus) === row.ingestionStatus
      : false,
    mime === undefined || typeof mime === 'string'
      ? mime === undefined || mime === row.mimeType
      : like(row.mimeType, mime.startsWith),
    nullableText(where.extractedText, row.extractedText),
    nullableText(where.extractionError, row.extractionError),
    dateFilter(where.updatedAt, row.updatedAt),
    and3(toList(where.AND).map((inner) => evaluate(inner, row))),
    where.OR === undefined ? true : or3(where.OR.map((inner) => evaluate(inner, row))),
    and3(toList(where.NOT).map((inner) => not3(evaluate(inner, row)))),
  ]);
}

const MIME_TYPES = ['video/mp4', 'audio/mpeg', 'application/pdf'];
const TEXTS = [null, '[Video file: a.mp4]', '[Audio file: a.mp3]', 'real text'];
const ERRORS = [null, 'CODE: reason'];
const UPDATED = [new Date(NOW - 1_000), new Date(CUTOFF), new Date(CUTOFF - 1), new Date(0)];
const STATUSES = [
  FileIngestionStatus.PENDING,
  FileIngestionStatus.PROCESSING,
  FileIngestionStatus.COMPLETED,
  FileIngestionStatus.FAILED,
];

const ROWS: EffectiveIngestionRow[] = MIME_TYPES.flatMap((mimeType) =>
  STATUSES.flatMap((ingestionStatus) =>
    TEXTS.flatMap((extractedText) =>
      ERRORS.flatMap((extractionError) =>
        UPDATED.map((updatedAt) => ({
          mimeType,
          ingestionStatus,
          extractedText,
          extractionError,
          updatedAt,
        })),
      ),
    ),
  ),
);

const shown = (row: EffectiveIngestionRow): FileIngestionStatus =>
  resolveEffectiveIngestionStatus(row, {
    ceilingMs: OWNER_PLACEHOLDER_PROCESSING_CEILING_MS,
    now: NOW,
  });

describe('effectiveIngestionStatusWhere', () => {
  it.each(STATUSES)('%s selects exactly the rows the owner is shown as %s', async (status) => {
    const where = await whereFor(status);
    for (const row of ROWS) {
      expect({ row, matched: evaluate(where, row) === true }).toEqual({
        row,
        matched: shown(row) === status,
      });
    }
  });

  it('puts every row under exactly one status filter', async () => {
    const filters = await Promise.all(STATUSES.map((status) => whereFor(status)));
    for (const row of ROWS) {
      const matches = filters.filter((where) => evaluate(where, row) === true);
      expect(matches).toHaveLength(1);
    }
  });

  it('PROCESSING includes a fresh placeholder video stored COMPLETED; COMPLETED excludes it', async () => {
    const video: EffectiveIngestionRow = {
      mimeType: 'video/mp4',
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractedText: '[Video file: clip.mp4]',
      extractionError: null,
      updatedAt: new Date(NOW - 60_000),
    };
    expect(evaluate(await whereFor(FileIngestionStatus.PROCESSING), video)).toBe(true);
    expect(evaluate(await whereFor(FileIngestionStatus.COMPLETED), video)).not.toBe(true);
  });

  it('keeps a COMPLETED row with no text under COMPLETED (the SQL NULL trap)', async () => {
    const empty: EffectiveIngestionRow = {
      mimeType: 'video/mp4',
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractedText: null,
      extractionError: null,
      updatedAt: new Date(NOW),
    };
    expect(evaluate(await whereFor(FileIngestionStatus.COMPLETED), empty)).toBe(true);
  });

  it('PENDING stays the stored column', async () => {
    expect(await whereFor(FileIngestionStatus.PENDING)).toEqual({
      ingestionStatus: FileIngestionStatus.PENDING,
    });
  });
});
