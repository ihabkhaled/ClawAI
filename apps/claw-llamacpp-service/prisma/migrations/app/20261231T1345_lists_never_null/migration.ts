#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/6390aea3c758203a3030b648253e7292a6e0410f6600378237c313d3bcc53ffe/contract';
import startContract from '../../snapshots/6390aea3c758203a3030b648253e7292a6e0410f6600378237c313d3bcc53ffe/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ff9aef48fe173ce7479f8150248c5c99a317fc5a97552982ed1e63702cb3fbd1/contract';
import endContract from '../../snapshots/ff9aef48fe173ce7479f8150248c5c99a317fc5a97552982ed1e63702cb3fbd1/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.FrontierCatalogEntry.capabilities',
        label: 'Turn a NULL list in "FrontierCatalogEntry"."capabilities" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "FrontierCatalogEntry" SET "capabilities" = COALESCE(array_remove("capabilities", NULL), '{}') WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "FrontierCatalogEntry" WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.PreflightOverrideAudit.reasons',
        label: 'Turn a NULL list in "PreflightOverrideAudit"."reasons" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "PreflightOverrideAudit" SET "reasons" = COALESCE(array_remove("reasons", NULL), '{}') WHERE "reasons" IS NULL OR array_position("reasons", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "PreflightOverrideAudit" WHERE "reasons" IS NULL OR array_position("reasons", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'FrontierCatalogEntry', column: 'capabilities' }),
      this.setDefault({
        schema: 'public',
        table: 'FrontierCatalogEntry',
        column: col('capabilities', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'PreflightOverrideAudit', column: 'reasons' }),
      this.setDefault({
        schema: 'public',
        table: 'PreflightOverrideAudit',
        column: col('reasons', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'FrontierCatalogEntry',
        constraint: 'FrontierCatalogEntry_capabilities_elem_not_null_7648f0ee',
        expression: sql`array_position("capabilities", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'PreflightOverrideAudit',
        constraint: 'PreflightOverrideAudit_reasons_elem_not_null_3036d3dd',
        expression: sql`array_position("reasons", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
