#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0c1482fc9e7e446fb495c8c39c007a7c16319ea7640c3f803ee3a60893670a18/contract';
import startContract from '../../snapshots/0c1482fc9e7e446fb495c8c39c007a7c16319ea7640c3f803ee3a60893670a18/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/5e730ae4f5739c8c4521c47a08b19800fbc3763ad6aaa201693dbef77faaacb7/contract';
import endContract from '../../snapshots/5e730ae4f5739c8c4521c47a08b19800fbc3763ad6aaa201693dbef77faaacb7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql , rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'clean.chat_threads.context_pack_ids',
        label: 'Turn a NULL list in "chat_threads"."context_pack_ids" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "chat_threads" SET "context_pack_ids" = COALESCE(array_remove("context_pack_ids", NULL), '{}') WHERE "context_pack_ids" IS NULL OR array_position("context_pack_ids", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "chat_threads" WHERE "context_pack_ids" IS NULL OR array_position("context_pack_ids", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.prompt_templates.tags',
        label: 'Turn a NULL list in "prompt_templates"."tags" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "prompt_templates" SET "tags" = COALESCE(array_remove("tags", NULL), '{}') WHERE "tags" IS NULL OR array_position("tags", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "prompt_templates" WHERE "tags" IS NULL OR array_position("tags", NULL) IS NOT NULL)` }],
      }),
      rawSql({
        id: 'clean.video_story_refunds.request_ids',
        label: 'Turn a NULL list in "video_story_refunds"."request_ids" into an empty one and drop NULL elements',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          {
            description: 'only rows that hold a NULL',
            sql: `UPDATE "video_story_refunds" SET "request_ids" = COALESCE(array_remove("request_ids", NULL), '{}') WHERE "request_ids" IS NULL OR array_position("request_ids", NULL) IS NOT NULL`,
          },
        ],
        postcheck: [{ description: 'no NULL left', sql: `SELECT NOT EXISTS (SELECT 1 FROM "video_story_refunds" WHERE "request_ids" IS NULL OR array_position("request_ids", NULL) IS NOT NULL)` }],
      }),
      this.setNotNull({ schema: 'public', table: 'chat_threads', column: 'context_pack_ids' }),
      this.setNotNull({ schema: 'public', table: 'prompt_templates', column: 'tags' }),
      this.setNotNull({ schema: 'public', table: 'video_story_refunds', column: 'request_ids' }),
      this.setDefault({
        schema: 'public',
        table: 'video_story_refunds',
        column: col('request_ids', 'text[]', {
          default: lit([]),
          codecRef: { codecId: 'pg/text@1', many: true },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'chat_threads',
        constraint: 'chat_threads_context_pack_ids_elem_not_null_d4537008',
        expression: sql`array_position("context_pack_ids", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'prompt_templates',
        constraint: 'prompt_templates_tags_elem_not_null_aecbe9e2',
        expression: sql`array_position("tags", NULL) IS NULL`,
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'video_story_refunds',
        constraint: 'video_story_refunds_request_ids_elem_not_null_29726f35',
        expression: sql`array_position("request_ids", NULL) IS NULL`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
