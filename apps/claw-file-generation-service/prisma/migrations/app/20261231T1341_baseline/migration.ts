#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9a13a19de1fcf9a2bd38e87e87ab611ce179819e81d6b3900d3d908ed1bba65a/contract';
import endContract from '../../snapshots/9a13a19de1fcf9a2bd38e87e87ab611ce179819e81d6b3900d3d908ed1bba65a/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'FileFormat',
        members: [
          'TXT',
          'MD',
          'PDF',
          'DOCX',
          'CSV',
          'JSON',
          'HTML',
          'XLSX',
          'PPTX',
          'ZIP',
          'ICS',
          'VCF',
          'SRT',
          'VTT',
          'IPYNB',
          'TEX',
          'EPUB',
          'STL',
          'ODT',
          'RTF',
          'PNG',
          'SVG',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'FileGenerationKind',
        members: ['DOCUMENT', 'NICHE', 'VISUAL', 'PROJECT', 'TRANSLATION'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'FileGenerationStatus',
        members: [
          'QUEUED',
          'STARTING',
          'GENERATING_CONTENT',
          'CONVERTING',
          'FINALIZING',
          'COMPLETED',
          'FAILED',
          'TIMED_OUT',
          'CANCELLED',
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'file_generation_assets',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('download_url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('expired_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generation_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mime_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('size_bytes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('storage_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'file_generation_events',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generation_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload_json', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('status', '"FileGenerationStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FileGenerationStatus' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'file_generations',
        columns: [
          col('assistant_message_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('content', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('error_params', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('filename', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('format', '"FileFormat"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FileFormat' } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', '"FileGenerationKind"', {
            notNull: true,
            default: lit('DOCUMENT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FileGenerationKind' } },
          }),
          col('latency_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('loss_notes', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('prompt', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('render_options', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('result_info', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"FileGenerationStatus"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FileGenerationStatus' } },
          }),
          col('thread_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_message_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'tunable_setting_history',
        columns: [
          col('action', 'character varying(16)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 16 } },
          }),
          col('actor_user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('new_value', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('old_value', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'character varying(500)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'tunable_settings',
        columns: [
          col('default_hash', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by_user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generation_assets',
        index: 'file_generation_assets_expires_at_expired_at_idx',
        columns: ['expires_at', 'expired_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generation_assets',
        index: 'file_generation_assets_generation_id_idx',
        columns: ['generation_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generation_events',
        index: 'file_generation_events_generation_id_created_at_idx',
        columns: ['generation_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generations',
        index: 'file_generations_assistant_message_id_idx',
        columns: ['assistant_message_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generations',
        index: 'file_generations_status_created_at_idx',
        columns: ['status', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generations',
        index: 'file_generations_thread_id_idx',
        columns: ['thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_generations',
        index: 'file_generations_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tunable_setting_history',
        index: 'tunable_setting_history_actor_user_id_idx',
        columns: ['actor_user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tunable_setting_history',
        index: 'tunable_setting_history_key_created_at_idx',
        columns: ['key', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'tunable_settings',
        index: 'tunable_settings_key_key',
        columns: ['key'],
        extras: { unique: true },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'file_generation_assets',
        foreignKey: {
          name: 'file_generation_assets_generation_id_fkey',
          columns: ['generation_id'],
          references: { schema: 'public', table: 'file_generations', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'file_generation_events',
        foreignKey: {
          name: 'file_generation_events_generation_id_fkey',
          columns: ['generation_id'],
          references: { schema: 'public', table: 'file_generations', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
