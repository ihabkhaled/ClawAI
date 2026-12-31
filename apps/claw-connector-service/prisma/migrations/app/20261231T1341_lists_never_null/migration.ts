#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/40bbbdce4967af08946bf7b16e94e3f572c5552f89079545c11d050159a29c05/contract';
import endContract from '../../snapshots/40bbbdce4967af08946bf7b16e94e3f572c5552f89079545c11d050159a29c05/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9fe5ab856931a5188ec3ca283f169f2155d54534e96ef1753ad49ff438c68435/contract';
import startContract from '../../snapshots/9fe5ab856931a5188ec3ca283f169f2155d54534e96ef1753ad49ff438c68435/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.connector_models.effort_values',
        label: 'Turn a NULL list in "connector_models"."effort_values" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "connector_models" SET "effort_values" = COALESCE(array_remove("effort_values", NULL), '{}') WHERE "effort_values" IS NULL OR array_position("effort_values", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "connector_models" WHERE "effort_values" IS NULL OR array_position("effort_values", NULL) IS NOT NULL)` }],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'connector_models',
        constraint: 'connector_models_effort_values_elem_not_null_55382048',
        expression: sql`array_position("effort_values", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
