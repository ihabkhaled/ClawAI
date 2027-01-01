#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/383631e75b2695ade2ecc69599e3f0d761ec5d5803835c1200daa338f8c445b8/contract';
import startContract from '../../snapshots/383631e75b2695ade2ecc69599e3f0d761ec5d5803835c1200daa338f8c445b8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/397d05c028dbc3b4a6de4be0d898c11e03db1bf11e299f7b709a8e05d5f1b146/contract';
import endContract from '../../snapshots/397d05c028dbc3b4a6de4be0d898c11e03db1bf11e299f7b709a8e05d5f1b146/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.workspace_provider_definitions.auth_modes',
        label: 'Turn a NULL list in "workspace_provider_definitions"."auth_modes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "workspace_provider_definitions" SET "auth_modes" = COALESCE(array_remove("auth_modes", NULL), '{}') WHERE "auth_modes" IS NULL OR array_position("auth_modes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "workspace_provider_definitions" WHERE "auth_modes" IS NULL OR array_position("auth_modes", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.workspace_provider_definitions.supported_objects',
        label: 'Turn a NULL list in "workspace_provider_definitions"."supported_objects" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "workspace_provider_definitions" SET "supported_objects" = COALESCE(array_remove("supported_objects", NULL), '{}') WHERE "supported_objects" IS NULL OR array_position("supported_objects", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "workspace_provider_definitions" WHERE "supported_objects" IS NULL OR array_position("supported_objects", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.workspace_provider_definitions.supported_actions',
        label: 'Turn a NULL list in "workspace_provider_definitions"."supported_actions" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "workspace_provider_definitions" SET "supported_actions" = COALESCE(array_remove("supported_actions", NULL), '{}') WHERE "supported_actions" IS NULL OR array_position("supported_actions", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "workspace_provider_definitions" WHERE "supported_actions" IS NULL OR array_position("supported_actions", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.workspace_provider_app_configs.scopes',
        label: 'Turn a NULL list in "workspace_provider_app_configs"."scopes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "workspace_provider_app_configs" SET "scopes" = COALESCE(array_remove("scopes", NULL), '{}') WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "workspace_provider_app_configs" WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.workspace_connectors.scopes',
        label: 'Turn a NULL list in "workspace_connectors"."scopes" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "workspace_connectors" SET "scopes" = COALESCE(array_remove("scopes", NULL), '{}') WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "workspace_connectors" WHERE "scopes" IS NULL OR array_position("scopes", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.workspace_chain_templates.required_providers',
        label: 'Turn a NULL list in "workspace_chain_templates"."required_providers" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "workspace_chain_templates" SET "required_providers" = COALESCE(array_remove("required_providers", NULL), '{}') WHERE "required_providers" IS NULL OR array_position("required_providers", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "workspace_chain_templates" WHERE "required_providers" IS NULL OR array_position("required_providers", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({
        schema: 'public',
        table: 'workspace_chain_templates',
        column: 'required_providers',
      }),
      this.setDefault({
        schema: 'public',
        table: 'workspace_chain_templates',
        column: col('required_providers', '"WorkspaceProvider"[]', {
          default: lit([]),
          codecRef: {
            codecId: 'pg/enum@1',
            typeParams: { typeName: 'WorkspaceProvider' },
            many: true,
          },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'workspace_connectors', column: 'scopes' }),
      this.setNotNull({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        column: 'scopes',
      }),
      this.setNotNull({
        schema: 'public',
        table: 'workspace_provider_definitions',
        column: 'auth_modes',
      }),
      this.setDefault({
        schema: 'public',
        table: 'workspace_provider_definitions',
        column: col('auth_modes', '"WorkspaceProviderAuthMode"[]', {
          default: lit([]),
          codecRef: {
            codecId: 'pg/enum@1',
            typeParams: { typeName: 'WorkspaceProviderAuthMode' },
            many: true,
          },
        }),
      }),
      this.setNotNull({
        schema: 'public',
        table: 'workspace_provider_definitions',
        column: 'supported_actions',
      }),
      this.setDefault({
        schema: 'public',
        table: 'workspace_provider_definitions',
        column: col('supported_actions', '"WorkspaceActionType"[]', {
          default: lit([]),
          codecRef: {
            codecId: 'pg/enum@1',
            typeParams: { typeName: 'WorkspaceActionType' },
            many: true,
          },
        }),
      }),
      this.setNotNull({
        schema: 'public',
        table: 'workspace_provider_definitions',
        column: 'supported_objects',
      }),
      this.setDefault({
        schema: 'public',
        table: 'workspace_provider_definitions',
        column: col('supported_objects', '"WorkspaceObjectType"[]', {
          default: lit([]),
          codecRef: {
            codecId: 'pg/enum@1',
            typeParams: { typeName: 'WorkspaceObjectType' },
            many: true,
          },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'workspace_chain_templates',
        constraint: 'workspace_chain_templates_required_providers_elem_not__d7e5e3f4',
        expression: sql`array_position("required_providers", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'workspace_connectors',
        constraint: 'workspace_connectors_scopes_elem_not_null_de6fcc8e',
        expression: sql`array_position("scopes", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        constraint: 'workspace_provider_app_configs_scopes_elem_not_null_de6fcc8e',
        expression: sql`array_position("scopes", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'workspace_provider_definitions',
        constraint: 'workspace_provider_definitions_auth_modes_elem_not_nul_73524520',
        expression: sql`array_position("auth_modes", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'workspace_provider_definitions',
        constraint: 'workspace_provider_definitions_supported_actions_elem__a6a3089e',
        expression: sql`array_position("supported_actions", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'workspace_provider_definitions',
        constraint: 'workspace_provider_definitions_supported_objects_elem__289fd7c3',
        expression: sql`array_position("supported_objects", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
