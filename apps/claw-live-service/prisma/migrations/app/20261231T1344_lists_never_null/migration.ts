#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/07a2147a82ca68e83c0c64fcbe51b976e33700a4db37c1b8ec0f571501517116/contract';
import startContract from '../../snapshots/07a2147a82ca68e83c0c64fcbe51b976e33700a4db37c1b8ec0f571501517116/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/2505bd77970edff8d0f8b08c0c175a1b7f06811d73dd8512b5499c4fb84589be/contract';
import endContract from '../../snapshots/2505bd77970edff8d0f8b08c0c175a1b7f06811d73dd8512b5499c4fb84589be/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.highlight_jobs.categories',
        label:
          'Turn a NULL list in "highlight_jobs"."categories" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "highlight_jobs" SET "categories" = COALESCE(array_remove("categories", NULL), '{}') WHERE "categories" IS NULL OR array_position("categories", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [
          {
            description: 'no NULL left',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM "highlight_jobs" WHERE "categories" IS NULL OR array_position("categories", NULL) IS NOT NULL)`,
          },
        ],
      }),
      rawSql({
        id: 'clean.highlight_youtube_accounts.scopes',
        label:
          'Turn a NULL list in "highlight_youtube_accounts"."scopes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "highlight_youtube_accounts" SET "scopes" = COALESCE(array_remove("scopes", NULL), '{}') WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [
          {
            description: 'no NULL left',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM "highlight_youtube_accounts" WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL)`,
          },
        ],
      }),
      this.setNotNull({ schema: 'public', table: 'highlight_jobs', column: 'categories' }),
      this.setDefault({
        schema: 'public',
        table: 'highlight_jobs',
        column: col('categories', '"HighlightCategory"[]', {
          default: lit([]),
          codecRef: {
            codecId: 'pg/enum@1',
            typeParams: { typeName: 'HighlightCategory' },
            many: true,
          },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'highlight_youtube_accounts', column: 'scopes' }),
      this.setDefault({
        schema: 'public',
        table: 'highlight_youtube_accounts',
        column: col('scopes', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'highlight_jobs',
        constraint: 'highlight_jobs_categories_elem_not_null_959d4498',
        expression: sql`array_position("categories", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'highlight_youtube_accounts',
        constraint: 'highlight_youtube_accounts_scopes_elem_not_null_de6fcc8e',
        expression: sql`array_position("scopes", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
