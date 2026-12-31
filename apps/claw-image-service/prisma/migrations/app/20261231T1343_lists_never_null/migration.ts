#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/cdab4baa951ca54c80730bb4e0f8833ed10a54f35f1348b8b4e1b244862d7374/contract';
import startContract from '../../snapshots/cdab4baa951ca54c80730bb4e0f8833ed10a54f35f1348b8b4e1b244862d7374/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e22b83d7e38a3f0dd7a5c6f4d9e33dfca455b93710e32dc19bf3d818d1527282/contract';
import endContract from '../../snapshots/e22b83d7e38a3f0dd7a5c6f4d9e33dfca455b93710e32dc19bf3d818d1527282/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.video_shots.reference_file_ids',
        label: 'Turn a NULL list in "video_shots"."reference_file_ids" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "video_shots" SET "reference_file_ids" = COALESCE(array_remove("reference_file_ids", NULL), '{}') WHERE "reference_file_ids" IS NULL OR array_position("reference_file_ids", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "video_shots" WHERE "reference_file_ids" IS NULL OR array_position("reference_file_ids", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'video_shots', column: 'reference_file_ids' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'video_shots',
        constraint: 'video_shots_reference_file_ids_elem_not_null_ab88eff8',
        expression: sql`array_position("reference_file_ids", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
