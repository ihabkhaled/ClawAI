#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0fcf8a7959cc6c116910d54502539c1b0333bf9f25845301afe84cfea22bbd72/contract';
import endContract from '../../snapshots/0fcf8a7959cc6c116910d54502539c1b0333bf9f25845301afe84cfea22bbd72/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/8285b7adda5f41157bd068d69b91cfe001918c120bf6e4df44da8bd017e48a28/contract';
import startContract from '../../snapshots/8285b7adda5f41157bd068d69b91cfe001918c120bf6e4df44da8bd017e48a28/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.plugin_catalog_entries.allowed_plan_slugs',
        label: 'Turn a NULL list in "plugin_catalog_entries"."allowed_plan_slugs" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "plugin_catalog_entries" SET "allowed_plan_slugs" = COALESCE(array_remove("allowed_plan_slugs", NULL), '{}') WHERE "allowed_plan_slugs" IS NULL OR array_position("allowed_plan_slugs", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "plugin_catalog_entries" WHERE "allowed_plan_slugs" IS NULL OR array_position("allowed_plan_slugs", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.plugin_tools.scopes',
        label: 'Turn a NULL list in "plugin_tools"."scopes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "plugin_tools" SET "scopes" = COALESCE(array_remove("scopes", NULL), '{}') WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "plugin_tools" WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'plugin_tools', column: 'scopes' }),
      this.setDefault({
        schema: 'public',
        table: 'plugin_tools',
        column: col('scopes', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'plugin_catalog_entries',
        constraint: 'plugin_catalog_entries_allowed_plan_slugs_elem_not_nul_2564761e',
        expression: sql`array_position("allowed_plan_slugs", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'plugin_tools',
        constraint: 'plugin_tools_scopes_elem_not_null_de6fcc8e',
        expression: sql`array_position("scopes", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
