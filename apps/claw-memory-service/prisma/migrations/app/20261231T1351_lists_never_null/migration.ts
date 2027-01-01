#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/03dc83dc81896e1f1a29a8c8980a97897e80aa5d56a180d270e813989b0807b9/contract';
import startContract from '../../snapshots/03dc83dc81896e1f1a29a8c8980a97897e80aa5d56a180d270e813989b0807b9/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e4fae5d097aaf03bc7719b34cf201f9b2f512976e38c6d66b74914de615431c1/contract';
import endContract from '../../snapshots/e4fae5d097aaf03bc7719b34cf201f9b2f512976e38c6d66b74914de615431c1/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.context_packs.tags',
        label: 'Turn a NULL list in "context_packs"."tags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "context_packs" SET "tags" = COALESCE(array_remove("tags", NULL), '{}') WHERE "tags" IS NULL OR array_position("tags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "context_packs" WHERE "tags" IS NULL OR array_position("tags", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.context_pack_usages.item_ids_used',
        label: 'Turn a NULL list in "context_pack_usages"."item_ids_used" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "context_pack_usages" SET "item_ids_used" = COALESCE(array_remove("item_ids_used", NULL), '{}') WHERE "item_ids_used" IS NULL OR array_position("item_ids_used", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "context_pack_usages" WHERE "item_ids_used" IS NULL OR array_position("item_ids_used", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.memory_records.tags',
        label: 'Turn a NULL list in "memory_records"."tags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "memory_records" SET "tags" = COALESCE(array_remove("tags", NULL), '{}') WHERE "tags" IS NULL OR array_position("tags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "memory_records" WHERE "tags" IS NULL OR array_position("tags", NULL) IS NOT NULL)` }],
      }),
      this.setDefault({
        schema: 'public',
        table: 'context_pack_usages',
        column: col('item_ids_used', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'context_pack_usages',
        constraint: 'context_pack_usages_item_ids_used_elem_not_null_a0f128f4',
        expression: sql`array_position("item_ids_used", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'context_packs',
        constraint: 'context_packs_tags_elem_not_null_aecbe9e2',
        expression: sql`array_position("tags", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'memory_records',
        constraint: 'memory_records_tags_elem_not_null_aecbe9e2',
        expression: sql`array_position("tags", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
