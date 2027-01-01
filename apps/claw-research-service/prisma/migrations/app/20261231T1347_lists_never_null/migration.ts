#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/3bc63312598d1ff5dc1146a4933507df02aa9f5f5aaa41909aabea5c3a25ddd7/contract';
import endContract from '../../snapshots/3bc63312598d1ff5dc1146a4933507df02aa9f5f5aaa41909aabea5c3a25ddd7/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9a847ff1f9c0b8b0f747baf4aa4d2510dfe86c6541cf0864c49f99a3e5a5c44c/contract';
import startContract from '../../snapshots/9a847ff1f9c0b8b0f747baf4aa4d2510dfe86c6541cf0864c49f99a3e5a5c44c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.fetch_jobs.links',
        label: 'Turn a NULL list in "fetch_jobs"."links" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "fetch_jobs" SET "links" = COALESCE(array_remove("links", NULL), '{}') WHERE "links" IS NULL OR array_position("links", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "fetch_jobs" WHERE "links" IS NULL OR array_position("links", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.page_cache.links',
        label: 'Turn a NULL list in "page_cache"."links" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "page_cache" SET "links" = COALESCE(array_remove("links", NULL), '{}') WHERE "links" IS NULL OR array_position("links", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "page_cache" WHERE "links" IS NULL OR array_position("links", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_catalog_sources.countries',
        label: 'Turn a NULL list in "research_catalog_sources"."countries" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_catalog_sources" SET "countries" = COALESCE(array_remove("countries", NULL), '{}') WHERE "countries" IS NULL OR array_position("countries", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_catalog_sources" WHERE "countries" IS NULL OR array_position("countries", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_catalog_sources.languages',
        label: 'Turn a NULL list in "research_catalog_sources"."languages" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_catalog_sources" SET "languages" = COALESCE(array_remove("languages", NULL), '{}') WHERE "languages" IS NULL OR array_position("languages", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_catalog_sources" WHERE "languages" IS NULL OR array_position("languages", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_disclosure_consents.recipientCategories',
        label: 'Turn a NULL list in "research_disclosure_consents"."recipientCategories" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_disclosure_consents" SET "recipientCategories" = COALESCE(array_remove("recipientCategories", NULL), '{}') WHERE "recipientCategories" IS NULL OR array_position("recipientCategories", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_disclosure_consents" WHERE "recipientCategories" IS NULL OR array_position("recipientCategories", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_disclosure_consents.categories',
        label: 'Turn a NULL list in "research_disclosure_consents"."categories" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_disclosure_consents" SET "categories" = COALESCE(array_remove("categories", NULL), '{}') WHERE "categories" IS NULL OR array_position("categories", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_disclosure_consents" WHERE "categories" IS NULL OR array_position("categories", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_jobs.questions',
        label: 'Turn a NULL list in "research_jobs"."questions" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_jobs" SET "questions" = COALESCE(array_remove("questions", NULL), '{}') WHERE "questions" IS NULL OR array_position("questions", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_jobs" WHERE "questions" IS NULL OR array_position("questions", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_jobs.languages',
        label: 'Turn a NULL list in "research_jobs"."languages" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_jobs" SET "languages" = COALESCE(array_remove("languages", NULL), '{}') WHERE "languages" IS NULL OR array_position("languages", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_jobs" WHERE "languages" IS NULL OR array_position("languages", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_jobs.countries',
        label: 'Turn a NULL list in "research_jobs"."countries" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_jobs" SET "countries" = COALESCE(array_remove("countries", NULL), '{}') WHERE "countries" IS NULL OR array_position("countries", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_jobs" WHERE "countries" IS NULL OR array_position("countries", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_platforms.domains',
        label: 'Turn a NULL list in "research_platforms"."domains" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_platforms" SET "domains" = COALESCE(array_remove("domains", NULL), '{}') WHERE "domains" IS NULL OR array_position("domains", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_platforms" WHERE "domains" IS NULL OR array_position("domains", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.research_platforms.languages',
        label: 'Turn a NULL list in "research_platforms"."languages" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "research_platforms" SET "languages" = COALESCE(array_remove("languages", NULL), '{}') WHERE "languages" IS NULL OR array_position("languages", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "research_platforms" WHERE "languages" IS NULL OR array_position("languages", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.search_providers.allowlistDomains',
        label: 'Turn a NULL list in "search_providers"."allowlistDomains" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "search_providers" SET "allowlistDomains" = COALESCE(array_remove("allowlistDomains", NULL), '{}') WHERE "allowlistDomains" IS NULL OR array_position("allowlistDomains", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "search_providers" WHERE "allowlistDomains" IS NULL OR array_position("allowlistDomains", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.search_providers.blocklistDomains',
        label: 'Turn a NULL list in "search_providers"."blocklistDomains" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "search_providers" SET "blocklistDomains" = COALESCE(array_remove("blocklistDomains", NULL), '{}') WHERE "blocklistDomains" IS NULL OR array_position("blocklistDomains", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "search_providers" WHERE "blocklistDomains" IS NULL OR array_position("blocklistDomains", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'fetch_jobs', column: 'links' }),
      this.setNotNull({ schema: 'public', table: 'page_cache', column: 'links' }),
      this.setNotNull({ schema: 'public', table: 'research_catalog_sources', column: 'countries' }),
      this.setNotNull({ schema: 'public', table: 'research_catalog_sources', column: 'languages' }),
      this.setNotNull({
        schema: 'public',
        table: 'research_disclosure_consents',
        column: 'categories',
      }),
      this.setDefault({
        schema: 'public',
        table: 'research_disclosure_consents',
        column: col('categories', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({
        schema: 'public',
        table: 'research_disclosure_consents',
        column: 'recipientCategories',
      }),
      this.setDefault({
        schema: 'public',
        table: 'research_disclosure_consents',
        column: col('recipientCategories', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.setNotNull({ schema: 'public', table: 'research_jobs', column: 'countries' }),
      this.setNotNull({ schema: 'public', table: 'research_jobs', column: 'languages' }),
      this.setNotNull({ schema: 'public', table: 'research_jobs', column: 'questions' }),
      this.setNotNull({ schema: 'public', table: 'research_platforms', column: 'domains' }),
      this.setNotNull({ schema: 'public', table: 'research_platforms', column: 'languages' }),
      this.setNotNull({ schema: 'public', table: 'search_providers', column: 'allowlistDomains' }),
      this.setNotNull({ schema: 'public', table: 'search_providers', column: 'blocklistDomains' }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'fetch_jobs',
        constraint: 'fetch_jobs_links_elem_not_null_2bed5629',
        expression: sql`array_position("links", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'page_cache',
        constraint: 'page_cache_links_elem_not_null_2bed5629',
        expression: sql`array_position("links", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_catalog_sources',
        constraint: 'research_catalog_sources_countries_elem_not_null_7182bde5',
        expression: sql`array_position("countries", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_catalog_sources',
        constraint: 'research_catalog_sources_languages_elem_not_null_d4aa0a00',
        expression: sql`array_position("languages", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_disclosure_consents',
        constraint: 'research_disclosure_consents_categories_elem_not_null_959d4498',
        expression: sql`array_position("categories", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_disclosure_consents',
        constraint: 'research_disclosure_consents_recipientCategories_elem__6431550a',
        expression: sql`array_position("recipientCategories", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_jobs',
        constraint: 'research_jobs_countries_elem_not_null_7182bde5',
        expression: sql`array_position("countries", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_jobs',
        constraint: 'research_jobs_languages_elem_not_null_d4aa0a00',
        expression: sql`array_position("languages", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_jobs',
        constraint: 'research_jobs_questions_elem_not_null_5358838e',
        expression: sql`array_position("questions", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_platforms',
        constraint: 'research_platforms_domains_elem_not_null_8447c83c',
        expression: sql`array_position("domains", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'research_platforms',
        constraint: 'research_platforms_languages_elem_not_null_d4aa0a00',
        expression: sql`array_position("languages", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'search_providers',
        constraint: 'search_providers_allowlistDomains_elem_not_null_828e7f5d',
        expression: sql`array_position("allowlistDomains", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'search_providers',
        constraint: 'search_providers_blocklistDomains_elem_not_null_edc0a4e3',
        expression: sql`array_position("blocklistDomains", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
