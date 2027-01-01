#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/03dc83dc81896e1f1a29a8c8980a97897e80aa5d56a180d270e813989b0807b9/contract';
import endContract from '../../snapshots/03dc83dc81896e1f1a29a8c8980a97897e80aa5d56a180d270e813989b0807b9/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
  rawSql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createExtension({ extension: 'vector' }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ContextPackItemType',
        members: ['TEXT', 'FILE', 'URL', 'MARKDOWN', 'SNIPPET', 'MEMORY_REF'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ContextPackScope',
        members: ['USER', 'WORKSPACE', 'PROJECT', 'THREAD'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ContextPackVisibility',
        members: ['PRIVATE', 'WORKSPACE', 'PUBLIC'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemoryAuditAction',
        members: [
          'CREATED',
          'UPDATED',
          'DELETED',
          'USED',
          'APPROVED',
          'REJECTED',
          'TOGGLED',
          'PAUSED',
          'RESUMED',
          'REDACTED',
          'IMPORTED',
          'EXPORTED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemoryRetention',
        members: ['PERMANENT', 'EXPIRING', 'AUTO_DECAY'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemoryScope',
        members: ['USER', 'THREAD', 'WORKSPACE', 'PROJECT'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemorySensitivity',
        members: ['NORMAL', 'SENSITIVE', 'REDACTED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemorySource',
        members: ['USER_MANUAL', 'AI_EXTRACTED', 'AUTOMATION_LEARNING', 'IMPORTED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemorySuggestionStatus',
        members: ['PENDING', 'APPROVED', 'REJECTED', 'AUTO_APPROVED', 'DISMISSED', 'EXPIRED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemoryTextOrigin',
        members: ['OWN', 'OUTSIDE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MemoryType',
        members: ['SUMMARY', 'FACT', 'PREFERENCE', 'INSTRUCTION'],
      }),
      this.createTable({
        schema: 'public',
        table: 'context_pack_attachments',
        columns: [
          col('attached_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('attached_by', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('context_pack_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('scope', '"ContextPackScope"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ContextPackScope' } },
          }),
          col('scope_ref', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'context_pack_items',
        columns: [
          col('compressed_summary', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('context_pack_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('embedded_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('embedding', 'vector(768)', {
            codecRef: { codecId: 'sql/raw@1', typeParams: { sql: 'vector(768)' } },
          }),
          col('file_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('item_type', '"ContextPackItemType"', {
            notNull: true,
            default: lit('TEXT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ContextPackItemType' } },
          }),
          col('legacy_type', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('memory_ref_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('pinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('sort_order', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('token_count_estimate', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'context_pack_templates',
        columns: [
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_system', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload_json', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'context_pack_usages',
        columns: [
          col('context_pack_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('item_ids_used', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('message_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('score', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'context_pack_versions',
        columns: [
          col('changed_by', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('context_pack_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload_json', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('summary', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'context_packs',
        columns: [
          col('color', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('icon', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last_used_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('legacy_scope', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('owner_user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('paused_until', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('pinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('quality_score', 'float8', {
            notNull: true,
            default: lit(0.5),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('scope', '"ContextPackScope"', {
            notNull: true,
            default: lit('USER'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ContextPackScope' } },
          }),
          col('scope_ref', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tags', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('template_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('use_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('visibility', '"ContextPackVisibility"', {
            notNull: true,
            default: lit('PRIVATE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ContextPackVisibility' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'memory_audit_logs',
        columns: [
          col('action', '"MemoryAuditAction"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryAuditAction' } },
          }),
          col('actor', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('details', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('memory_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'memory_preferences',
        columns: [
          col('auto_approve_threshold', 'float8', {
            notNull: true,
            default: lit(0.85),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('default_expires_in_days', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('default_retention', '"MemoryRetention"', {
            notNull: true,
            default: lit('PERMANENT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryRetention' } },
          }),
          col('paused_all', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('redact_by_default', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['user_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'memory_records',
        columns: [
          col('category', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('confidence', 'float8', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('embedded_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('embedding', 'vector(768)', {
            codecRef: { codecId: 'sql/raw@1', typeParams: { sql: 'vector(768)' } },
          }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last_used_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('paused_until', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('pinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('priority', 'int4', {
            notNull: true,
            default: lit(50),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('provenance_json', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('quality_score', 'float8', {
            notNull: true,
            default: lit(0.5),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('retention_policy', '"MemoryRetention"', {
            notNull: true,
            default: lit('PERMANENT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryRetention' } },
          }),
          col('scope', '"MemoryScope"', {
            notNull: true,
            default: lit('USER'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryScope' } },
          }),
          col('scope_ref', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sensitivity', '"MemorySensitivity"', {
            notNull: true,
            default: lit('NORMAL'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemorySensitivity' } },
          }),
          col('source', '"MemorySource"', {
            notNull: true,
            default: lit('USER_MANUAL'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemorySource' } },
          }),
          col('source_message_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_thread_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tags', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('text_origin', '"MemoryTextOrigin"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryTextOrigin' } },
          }),
          col('type', '"MemoryType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryType' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('use_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'memory_suggestions',
        columns: [
          col('confidence', 'float8', { notNull: true, codecRef: { codecId: 'pg/float8@1' } }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('decided_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('decided_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('resulting_memory_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sensitivity', '"MemorySensitivity"', {
            notNull: true,
            default: lit('NORMAL'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemorySensitivity' } },
          }),
          col('source_message_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_thread_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"MemorySuggestionStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemorySuggestionStatus' } },
          }),
          col('text_origin', '"MemoryTextOrigin"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryTextOrigin' } },
          }),
          col('type', '"MemoryType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MemoryType' } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'memory_usages',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('memory_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('message_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('score', 'float8', { notNull: true, codecRef: { codecId: 'pg/float8@1' } }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_object_embeddings',
        columns: [
          col('content_hash', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('content_snippet', 'character varying(2048)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2048 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('embedding', 'vector(768)', {
            notNull: true,
            codecRef: { codecId: 'sql/raw@1', typeParams: { sql: 'vector(768)' } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('object_type', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('provider', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('workspace_object_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_attachments',
        index: 'context_pack_attachments_pack_scope_ref_unique',
        columns: ['context_pack_id', 'scope', 'scope_ref'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_attachments',
        index: 'context_pack_attachments_scope_scope_ref_idx',
        columns: ['scope', 'scope_ref'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_items',
        index: 'context_pack_items_context_pack_id_idx',
        columns: ['context_pack_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_items',
        index: 'context_pack_items_is_enabled_idx',
        columns: ['is_enabled'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_items',
        index: 'context_pack_items_sort_order_idx',
        columns: ['sort_order'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_templates',
        index: 'context_pack_templates_category_idx',
        columns: ['category'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_templates',
        index: 'context_pack_templates_isSystem_idx',
        columns: ['is_system'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_usages',
        index: 'context_pack_usages_packId_createdAt_idx',
        columns: ['context_pack_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_usages',
        index: 'context_pack_usages_thread_id_idx',
        columns: ['thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_versions',
        index: 'context_pack_versions_packId_createdAt_idx',
        columns: ['context_pack_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_pack_versions',
        index: 'context_pack_versions_packId_version_unique',
        columns: ['context_pack_id', 'version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_packs',
        index: 'context_packs_scope_scope_ref_idx',
        columns: ['scope', 'scope_ref'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_packs',
        index: 'context_packs_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'context_packs',
        index: 'context_packs_visibility_idx',
        columns: ['visibility'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_audit_logs',
        index: 'memory_audit_logs_memory_id_idx',
        columns: ['memory_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_audit_logs',
        index: 'memory_audit_logs_userId_createdAt_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_records',
        index: 'memory_records_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_records',
        index: 'memory_records_is_enabled_idx',
        columns: ['is_enabled'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_records',
        index: 'memory_records_scope_scope_ref_idx',
        columns: ['scope', 'scope_ref'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_records',
        index: 'memory_records_type_idx',
        columns: ['type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_records',
        index: 'memory_records_userId_scope_isEnabled_updatedAt_idx',
        columns: ['user_id', 'scope', 'is_enabled', 'updated_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_records',
        index: 'memory_records_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_suggestions',
        index: 'memory_suggestions_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_suggestions',
        index: 'memory_suggestions_userId_status_idx',
        columns: ['user_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_usages',
        index: 'memory_usages_memory_id_idx',
        columns: ['memory_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_usages',
        index: 'memory_usages_message_id_idx',
        columns: ['message_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_usages',
        index: 'memory_usages_thread_id_idx',
        columns: ['thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'memory_usages',
        index: 'memory_usages_userId_createdAt_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_object_embeddings',
        index: 'workspace_object_embeddings_object_hash_key',
        columns: ['workspace_object_id', 'content_hash'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_object_embeddings',
        index: 'workspace_object_embeddings_provider_idx',
        columns: ['provider'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_object_embeddings',
        index: 'workspace_object_embeddings_user_id_idx',
        columns: ['user_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'context_pack_attachments',
        foreignKey: {
          name: 'context_pack_attachments_contextPackId_fkey',
          columns: ['context_pack_id'],
          references: { schema: 'public', table: 'context_packs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'context_pack_items',
        foreignKey: {
          name: 'context_pack_items_context_pack_id_fkey',
          columns: ['context_pack_id'],
          references: { schema: 'public', table: 'context_packs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'context_pack_usages',
        foreignKey: {
          name: 'context_pack_usages_contextPackId_fkey',
          columns: ['context_pack_id'],
          references: { schema: 'public', table: 'context_packs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'context_pack_versions',
        foreignKey: {
          name: 'context_pack_versions_contextPackId_fkey',
          columns: ['context_pack_id'],
          references: { schema: 'public', table: 'context_packs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // Indexes with an operator class, which a contract cannot state.
      rawSql({
        id: "workspace_object_embeddings_vec_idx",
        label: "Create index \"workspace_object_embeddings_vec_idx\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'workspace_object_embeddings_vec_idx')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX workspace_object_embeddings_vec_idx ON workspace_object_embeddings USING ivfflat (embedding vector_cosine_ops) WITH (lists='100')` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'workspace_object_embeddings_vec_idx')` }],
      }),
      rawSql({
        id: "context_pack_items_embedding_ivfflat",
        label: "Create index \"context_pack_items_embedding_ivfflat\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'context_pack_items_embedding_ivfflat')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX context_pack_items_embedding_ivfflat ON context_pack_items USING ivfflat (embedding vector_cosine_ops) WITH (lists='100')` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'context_pack_items_embedding_ivfflat')` }],
      }),
      rawSql({
        id: "memory_records_embedding_ivfflat",
        label: "Create index \"memory_records_embedding_ivfflat\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'memory_records_embedding_ivfflat')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX memory_records_embedding_ivfflat ON memory_records USING ivfflat (embedding vector_cosine_ops) WITH (lists='100')` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'memory_records_embedding_ivfflat')` }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
