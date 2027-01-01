#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/37f45c08d38a51327a6333a869e4ab79d9f1be80595594c5de9ba7ad1fb3a30d/contract';
import endContract from '../../snapshots/37f45c08d38a51327a6333a869e4ab79d9f1be80595594c5de9ba7ad1fb3a30d/contract.json' with { type: 'json' };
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
        typeName: 'FileIngestionStatus',
        members: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'FilePurpose',
        members: ['LIBRARY', 'IMAGE_MASK', 'WEB_PICTURE'],
      }),
      this.createTable({
        schema: 'public',
        table: 'deleted_accounts',
        columns: [
          col('account_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('deleted_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('event_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('purged_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['account_hash'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'file_chunks',
        columns: [
          col('chunk_index', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('file_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'files',
        columns: [
          col('archive_path', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('extracted_text', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('extraction_error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('extraction_metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('filename', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ingestion_status', '"FileIngestionStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FileIngestionStatus' } },
          }),
          col('is_extracted', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('mime_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parent_file_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('provenance', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('purpose', '"FilePurpose"', {
            notNull: true,
            default: lit('LIBRARY'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FilePurpose' } },
          }),
          col('retention_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('size_bytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('storage_path', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'payg_pending_finalizes',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('first_failed_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('hold', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reservation_id', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
        ],
        constraints: [primaryKey(['reservation_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'published_artifacts',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('filename', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mime_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('public_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sha256', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('size_bytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'transcription_platform_costs',
        columns: [
          col('cost_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('duration_seconds', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('estimated', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('surface', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'deleted_accounts',
        index: 'deleted_accounts_purged_at_next_attempt_at_idx',
        columns: ['purged_at', 'next_attempt_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_chunks',
        index: 'file_chunks_chunk_index_idx',
        columns: ['chunk_index'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_chunks',
        index: 'file_chunks_file_id_idx',
        columns: ['file_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'files',
        index: 'files_ingestion_status_idx',
        columns: ['ingestion_status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'files',
        index: 'files_parent_file_id_idx',
        columns: ['parent_file_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'files',
        index: 'files_retention_expires_at_idx',
        columns: ['retention_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'files',
        index: 'files_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payg_pending_finalizes',
        index: 'payg_pending_finalizes_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'published_artifacts',
        index: 'published_artifacts_public_id_key',
        columns: ['public_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'published_artifacts',
        index: 'published_artifacts_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'transcription_platform_costs',
        index: 'transcription_platform_costs_created_at_idx',
        columns: ['created_at'],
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
        table: 'file_chunks',
        foreignKey: {
          name: 'file_chunks_file_id_fkey',
          columns: ['file_id'],
          references: { schema: 'public', table: 'files', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
