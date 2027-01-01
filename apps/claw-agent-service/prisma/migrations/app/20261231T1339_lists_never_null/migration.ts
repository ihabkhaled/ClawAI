#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/86e95e727ce63511c500e073f9f0e70fe5e23114030228e0da7c47dbcc2fe7b1/contract';
import startContract from '../../snapshots/86e95e727ce63511c500e073f9f0e70fe5e23114030228e0da7c47dbcc2fe7b1/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a606be0201858c17ebe98ef0cc0153639a89c86c68ad36f6936c7189c2bbf020/contract';
import endContract from '../../snapshots/a606be0201858c17ebe98ef0cc0153639a89c86c68ad36f6936c7189c2bbf020/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.organization_policies.allowedTools',
        label: 'Turn a NULL list in "organization_policies"."allowedTools" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "organization_policies" SET "allowedTools" = COALESCE(array_remove("allowedTools", NULL), '{}') WHERE "allowedTools" IS NULL OR array_position("allowedTools", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "organization_policies" WHERE "allowedTools" IS NULL OR array_position("allowedTools", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.organization_policies.allowedModels',
        label: 'Turn a NULL list in "organization_policies"."allowedModels" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "organization_policies" SET "allowedModels" = COALESCE(array_remove("allowedModels", NULL), '{}') WHERE "allowedModels" IS NULL OR array_position("allowedModels", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "organization_policies" WHERE "allowedModels" IS NULL OR array_position("allowedModels", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.organization_policies.deniedEffects',
        label: 'Turn a NULL list in "organization_policies"."deniedEffects" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "organization_policies" SET "deniedEffects" = COALESCE(array_remove("deniedEffects", NULL), '{}') WHERE "deniedEffects" IS NULL OR array_position("deniedEffects", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "organization_policies" WHERE "deniedEffects" IS NULL OR array_position("deniedEffects", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.organization_policies.requireApproval',
        label: 'Turn a NULL list in "organization_policies"."requireApproval" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "organization_policies" SET "requireApproval" = COALESCE(array_remove("requireApproval", NULL), '{}') WHERE "requireApproval" IS NULL OR array_position("requireApproval", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "organization_policies" WHERE "requireApproval" IS NULL OR array_position("requireApproval", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.scheduled_commands.runnerLabels',
        label: 'Turn a NULL list in "scheduled_commands"."runnerLabels" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "scheduled_commands" SET "runnerLabels" = COALESCE(array_remove("runnerLabels", NULL), '{}') WHERE "runnerLabels" IS NULL OR array_position("runnerLabels", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "scheduled_commands" WHERE "runnerLabels" IS NULL OR array_position("runnerLabels", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({
        schema: 'public',
        table: 'organization_policies',
        column: 'allowedModels',
      }),
      this.setNotNull({ schema: 'public', table: 'organization_policies', column: 'allowedTools' }),
      this.setNotNull({
        schema: 'public',
        table: 'organization_policies',
        column: 'deniedEffects',
      }),
      this.setNotNull({
        schema: 'public',
        table: 'organization_policies',
        column: 'requireApproval',
      }),
      this.setNotNull({ schema: 'public', table: 'scheduled_commands', column: 'runnerLabels' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'organization_policies',
        constraint: 'organization_policies_allowedModels_elem_not_null_745adfad',
        expression: sql`array_position("allowedModels", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'organization_policies',
        constraint: 'organization_policies_allowedTools_elem_not_null_8fcf89a6',
        expression: sql`array_position("allowedTools", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'organization_policies',
        constraint: 'organization_policies_deniedEffects_elem_not_null_a9789993',
        expression: sql`array_position("deniedEffects", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'organization_policies',
        constraint: 'organization_policies_requireApproval_elem_not_null_bbd8cedd',
        expression: sql`array_position("requireApproval", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'scheduled_commands',
        constraint: 'scheduled_commands_runnerLabels_elem_not_null_3749b9e3',
        expression: sql`array_position("runnerLabels", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
