#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/9a13a19de1fcf9a2bd38e87e87ab611ce179819e81d6b3900d3d908ed1bba65a/contract';
import startContract from '../../snapshots/9a13a19de1fcf9a2bd38e87e87ab611ce179819e81d6b3900d3d908ed1bba65a/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/d7023ce89cd8819b4541ed442a62d76e3937f640b3de4b8cdb6afa0e9101b7c8/contract';
import endContract from '../../snapshots/d7023ce89cd8819b4541ed442a62d76e3937f640b3de4b8cdb6afa0e9101b7c8/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.file_generations.loss_notes',
        label: 'Turn a NULL list in "file_generations"."loss_notes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "file_generations" SET "loss_notes" = COALESCE(array_remove("loss_notes", NULL), '{}') WHERE "loss_notes" IS NULL OR array_position("loss_notes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "file_generations" WHERE "loss_notes" IS NULL OR array_position("loss_notes", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'file_generations', column: 'loss_notes' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'file_generations',
        constraint: 'file_generations_loss_notes_elem_not_null_b0a851bb',
        expression: sql`array_position("loss_notes", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
