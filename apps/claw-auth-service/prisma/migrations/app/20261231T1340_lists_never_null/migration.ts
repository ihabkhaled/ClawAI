#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9f3c8cb246e066713e60c5958fd5998d10c80f25755f050d611881220d649ecb/contract';
import endContract from '../../snapshots/9f3c8cb246e066713e60c5958fd5998d10c80f25755f050d611881220d649ecb/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/bf85c0be85505e45ff51fef4e98d129290d449fb36e93322cc56a82f526795d1/contract';
import startContract from '../../snapshots/bf85c0be85505e45ff51fef4e98d129290d449fb36e93322cc56a82f526795d1/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.plans.affordability_show',
        label: 'Turn a NULL list in "plans"."affordability_show" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "plans" SET "affordability_show" = COALESCE(array_remove("affordability_show", NULL), '{}') WHERE "affordability_show" IS NULL OR array_position("affordability_show", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "plans" WHERE "affordability_show" IS NULL OR array_position("affordability_show", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.plans.affordability_hide',
        label: 'Turn a NULL list in "plans"."affordability_hide" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "plans" SET "affordability_hide" = COALESCE(array_remove("affordability_hide", NULL), '{}') WHERE "affordability_hide" IS NULL OR array_position("affordability_hide", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "plans" WHERE "affordability_hide" IS NULL OR array_position("affordability_hide", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.plans.allowed_cost_classes',
        label: 'Turn a NULL list in "plans"."allowed_cost_classes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "plans" SET "allowed_cost_classes" = COALESCE(array_remove("allowed_cost_classes", NULL), '{}') WHERE "allowed_cost_classes" IS NULL OR array_position("allowed_cost_classes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "plans" WHERE "allowed_cost_classes" IS NULL OR array_position("allowed_cost_classes", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.roles.offered_permissions',
        label: 'Turn a NULL list in "roles"."offered_permissions" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "roles" SET "offered_permissions" = COALESCE(array_remove("offered_permissions", NULL), '{}') WHERE "offered_permissions" IS NULL OR array_position("offered_permissions", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "roles" WHERE "offered_permissions" IS NULL OR array_position("offered_permissions", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.ops_access_tokens.scopes',
        label: 'Turn a NULL list in "ops_access_tokens"."scopes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "ops_access_tokens" SET "scopes" = COALESCE(array_remove("scopes", NULL), '{}') WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "ops_access_tokens" WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.thread_job_budgets.feature_reservation_ids',
        label: 'Turn a NULL list in "thread_job_budgets"."feature_reservation_ids" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "thread_job_budgets" SET "feature_reservation_ids" = COALESCE(array_remove("feature_reservation_ids", NULL), '{}') WHERE "feature_reservation_ids" IS NULL OR array_position("feature_reservation_ids", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "thread_job_budgets" WHERE "feature_reservation_ids" IS NULL OR array_position("feature_reservation_ids", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'ops_access_tokens', column: 'scopes' }),
      this.setDefault({
        schema: 'public',
        table: 'ops_access_tokens',
        column: col('scopes', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'plans', column: 'allowed_cost_classes' }),
      this.setNotNull({ schema: 'public', table: 'roles', column: 'offered_permissions' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'ops_access_tokens',
        constraint: 'ops_access_tokens_scopes_elem_not_null_de6fcc8e',
        expression: sql`array_position("scopes", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'plans',
        constraint: 'plans_affordability_hide_elem_not_null_7018363a',
        expression: sql`array_position("affordability_hide", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'plans',
        constraint: 'plans_affordability_show_elem_not_null_d27559b2',
        expression: sql`array_position("affordability_show", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'plans',
        constraint: 'plans_allowed_cost_classes_elem_not_null_c5c67cea',
        expression: sql`array_position("allowed_cost_classes", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'roles',
        constraint: 'roles_offered_permissions_elem_not_null_8424bb90',
        expression: sql`array_position("offered_permissions", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'thread_job_budgets',
        constraint: 'thread_job_budgets_feature_reservation_ids_elem_not_nu_38b8b389',
        expression: sql`array_position("feature_reservation_ids", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
