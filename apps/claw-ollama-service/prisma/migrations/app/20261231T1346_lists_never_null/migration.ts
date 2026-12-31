#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5c053b8551afe36521a9aa76bd587676e3e194165cb2d1f026faf484004c6a19/contract';
import startContract from '../../snapshots/5c053b8551afe36521a9aa76bd587676e3e194165cb2d1f026faf484004c6a19/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a911102de61b2cb1ba47d56fe2b2f2d501501d94cf5b44e93fc45d73d314c830/contract';
import endContract from '../../snapshots/a911102de61b2cb1ba47d56fe2b2f2d501501d94cf5b44e93fc45d73d314c830/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.discovery_sources.categories',
        label: 'Turn a NULL list in "discovery_sources"."categories" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "discovery_sources" SET "categories" = COALESCE(array_remove("categories", NULL), '{}') WHERE "categories" IS NULL OR array_position("categories", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "discovery_sources" WHERE "categories" IS NULL OR array_position("categories", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.model_catalog_entries.capabilities',
        label: 'Turn a NULL list in "model_catalog_entries"."capabilities" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "model_catalog_entries" SET "capabilities" = COALESCE(array_remove("capabilities", NULL), '{}') WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "model_catalog_entries" WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.model_catalog_entries.business_categories',
        label: 'Turn a NULL list in "model_catalog_entries"."business_categories" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "model_catalog_entries" SET "business_categories" = COALESCE(array_remove("business_categories", NULL), '{}') WHERE "business_categories" IS NULL OR array_position("business_categories", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "model_catalog_entries" WHERE "business_categories" IS NULL OR array_position("business_categories", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.model_catalog_entries.hardware_profiles',
        label: 'Turn a NULL list in "model_catalog_entries"."hardware_profiles" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "model_catalog_entries" SET "hardware_profiles" = COALESCE(array_remove("hardware_profiles", NULL), '{}') WHERE "hardware_profiles" IS NULL OR array_position("hardware_profiles", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "model_catalog_entries" WHERE "hardware_profiles" IS NULL OR array_position("hardware_profiles", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.model_catalog_entries.search_browser_reasons',
        label: 'Turn a NULL list in "model_catalog_entries"."search_browser_reasons" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "model_catalog_entries" SET "search_browser_reasons" = COALESCE(array_remove("search_browser_reasons", NULL), '{}') WHERE "search_browser_reasons" IS NULL OR array_position("search_browser_reasons", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "model_catalog_entries" WHERE "search_browser_reasons" IS NULL OR array_position("search_browser_reasons", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.discovery_candidates.capabilities',
        label: 'Turn a NULL list in "discovery_candidates"."capabilities" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "discovery_candidates" SET "capabilities" = COALESCE(array_remove("capabilities", NULL), '{}') WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "discovery_candidates" WHERE "capabilities" IS NULL OR array_position("capabilities", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.discovery_candidates.business_categories',
        label: 'Turn a NULL list in "discovery_candidates"."business_categories" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "discovery_candidates" SET "business_categories" = COALESCE(array_remove("business_categories", NULL), '{}') WHERE "business_categories" IS NULL OR array_position("business_categories", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "discovery_candidates" WHERE "business_categories" IS NULL OR array_position("business_categories", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.discovery_candidates.hardware_profiles',
        label: 'Turn a NULL list in "discovery_candidates"."hardware_profiles" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "discovery_candidates" SET "hardware_profiles" = COALESCE(array_remove("hardware_profiles", NULL), '{}') WHERE "hardware_profiles" IS NULL OR array_position("hardware_profiles", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "discovery_candidates" WHERE "hardware_profiles" IS NULL OR array_position("hardware_profiles", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({
        schema: 'public',
        table: 'discovery_candidates',
        column: 'business_categories',
      }),
      this.setNotNull({ schema: 'public', table: 'discovery_candidates', column: 'capabilities' }),
      this.setNotNull({
        schema: 'public',
        table: 'discovery_candidates',
        column: 'hardware_profiles',
      }),
      this.setNotNull({ schema: 'public', table: 'discovery_sources', column: 'categories' }),
      this.setNotNull({
        schema: 'public',
        table: 'model_catalog_entries',
        column: 'business_categories',
      }),
      this.setNotNull({ schema: 'public', table: 'model_catalog_entries', column: 'capabilities' }),
      this.setDefault({
        schema: 'public',
        table: 'model_catalog_entries',
        column: col('capabilities', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({
        schema: 'public',
        table: 'model_catalog_entries',
        column: 'hardware_profiles',
      }),
      this.setNotNull({
        schema: 'public',
        table: 'model_catalog_entries',
        column: 'search_browser_reasons',
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'discovery_candidates',
        constraint: 'discovery_candidates_business_categories_elem_not_null_4c5fdbd5',
        expression: sql`array_position("business_categories", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'discovery_candidates',
        constraint: 'discovery_candidates_capabilities_elem_not_null_7648f0ee',
        expression: sql`array_position("capabilities", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'discovery_candidates',
        constraint: 'discovery_candidates_hardware_profiles_elem_not_null_dc00f4f4',
        expression: sql`array_position("hardware_profiles", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'discovery_sources',
        constraint: 'discovery_sources_categories_elem_not_null_959d4498',
        expression: sql`array_position("categories", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'model_catalog_entries',
        constraint: 'model_catalog_entries_business_categories_elem_not_nul_4c5fdbd5',
        expression: sql`array_position("business_categories", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'model_catalog_entries',
        constraint: 'model_catalog_entries_capabilities_elem_not_null_7648f0ee',
        expression: sql`array_position("capabilities", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'model_catalog_entries',
        constraint: 'model_catalog_entries_hardware_profiles_elem_not_null_dc00f4f4',
        expression: sql`array_position("hardware_profiles", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'model_catalog_entries',
        constraint: 'model_catalog_entries_search_browser_reasons_elem_not__df2099a3',
        expression: sql`array_position("search_browser_reasons", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
