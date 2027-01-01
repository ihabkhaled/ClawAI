#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0c1482fc9e7e446fb495c8c39c007a7c16319ea7640c3f803ee3a60893670a18/contract';
import endContract from '../../snapshots/0c1482fc9e7e446fb495c8c39c007a7c16319ea7640c3f803ee3a60893670a18/contract.json' with { type: 'json' };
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
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ChatDailyUsageKind',
        members: ['CHAT', 'MESSAGE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ChatShareAssetScanStatus',
        members: ['PENDING', 'APPROVED', 'REJECTED', 'UNAVAILABLE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ChatShareSafetyStatus',
        members: ['PENDING', 'APPROVED', 'REJECTED', 'REQUIRES_REVIEW'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ChatShareStatus',
        members: ['ACTIVE', 'REVOKED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ChatShareVisibility',
        members: ['PRIVATE', 'PUBLIC_UNLISTED', 'PUBLIC_INDEXED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'MessageRole',
        members: ['SYSTEM', 'USER', 'ASSISTANT', 'TOOL'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'RoutingMode',
        members: [
          'AUTO',
          'MANUAL_MODEL',
          'LOCAL_ONLY',
          'PRIVACY_FIRST',
          'LOW_LATENCY',
          'HIGH_REASONING',
          'COST_SAVER',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ThreadOrigin',
        members: ['WEB', 'CODING_AGENT', 'CODING_AGENT_CLI'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'VideoStoryRefundState',
        members: ['OPEN', 'PENDING', 'DONE', 'FAILED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_background_runs',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('heartbeat_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_daily_usage',
        columns: [
          col('day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', '"ChatDailyUsageKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ChatDailyUsageKind' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('used', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['user_id', 'day', 'kind'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_message_context_receipts',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('message_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload_json', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_messages',
        columns: [
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('edited_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('estimated_cost', 'numeric(12,8)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 8 },
            },
          }),
          col('feedback', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('latency_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('original_content', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('provider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('role', '"MessageRole"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MessageRole' } },
          }),
          col('router_model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('routing_mode', '"RoutingMode"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RoutingMode' } },
          }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('used_fallback', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_share_message_assets',
        columns: [
          col('alt_text', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('byte_size', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('chat_share_message_id', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mime_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('public_asset_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('scan_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scan_status', '"ChatShareAssetScanStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'ChatShareAssetScanStatus' },
            },
          }),
          col('scanned_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('sequence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('stored_file_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_share_messages',
        columns: [
          col('answer_stopped', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('answer_truncated', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('chat_share_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_label', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('original_created_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('provider_label', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('public_message_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('role', '"MessageRole"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'MessageRole' } },
          }),
          col('sequence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_shares',
        columns: [
          col('ads_eligible', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('content_locale', 'text', {
            notNull: true,
            default: lit('en'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('index_eligible', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last_snapshot_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('message_count', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('owner_user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('public_share_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('published_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('revoked_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('safety_status', '"ChatShareSafetyStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ChatShareSafetyStatus' } },
          }),
          col('snapshot_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', '"ChatShareStatus"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ChatShareStatus' } },
          }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('visibility', '"ChatShareVisibility"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ChatShareVisibility' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_threads',
        columns: [
          col('branch_root_thread_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('branched_from_message_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('branched_from_thread_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('context_pack_ids', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('critic_enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('critic_model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_archived', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_pinned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('judge_enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('judge_model', 'character varying(255)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 255 } },
          }),
          col('last_model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('last_provider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('max_reroute_attempts', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('max_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('origin', '"ThreadOrigin"', {
            notNull: true,
            default: lit('WEB'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ThreadOrigin' } },
          }),
          col('preferred_model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('preferred_provider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('quality_threshold', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('repository_ref', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('routing_mode', '"RoutingMode"', {
            notNull: true,
            default: lit('AUTO'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RoutingMode' } },
          }),
          col('system_prompt', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('temperature', 'float8', { default: lit(0.7), codecRef: { codecId: 'pg/float8@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('use_context', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('use_cross_thread_context', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('use_memory', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_turn_charges',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('slot', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('turn_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['turn_key', 'slot'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'file_delivery_records',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('file_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('filename', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('message_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mime_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mode', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('supports_vision', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'message_attachments',
        columns: [
          col('file_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('message_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'prompt_templates',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_favorite', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last_used_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('tags', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('usage_count', 'int4', {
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
      this.createTable({
        schema: 'public',
        table: 'video_story_refunds',
        columns: [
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
          col('id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('request_ids', 'text[]', { codecRef: { codecId: 'pg/text@1', many: true } }),
          col('state', '"VideoStoryRefundState"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'VideoStoryRefundState' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_background_runs',
        index: 'chat_background_runs_heartbeat_at_idx',
        columns: ['heartbeat_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_message_context_receipts',
        index: 'chat_message_context_receipts_message_id_unique',
        columns: ['message_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_message_context_receipts',
        index: 'chat_message_context_receipts_thread_id_idx',
        columns: ['thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_message_context_receipts',
        index: 'chat_message_context_receipts_userId_createdAt_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_thread_id_created_at_idx',
        columns: ['thread_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_thread_id_idx',
        columns: ['thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_message_assets',
        index: 'chat_share_message_assets_message_idx',
        columns: ['chat_share_message_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_message_assets',
        index: 'chat_share_message_assets_message_sequence_key',
        columns: ['chat_share_message_id', 'sequence'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_message_assets',
        index: 'chat_share_message_assets_public_asset_id_key',
        columns: ['public_asset_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_message_assets',
        index: 'chat_share_message_assets_scan_status_idx',
        columns: ['scan_status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_messages',
        index: 'chat_share_messages_chat_share_id_idx',
        columns: ['chat_share_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_messages',
        index: 'chat_share_messages_chat_share_id_sequence_key',
        columns: ['chat_share_id', 'sequence'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_share_messages',
        index: 'chat_share_messages_public_message_id_key',
        columns: ['public_message_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_shares',
        index: 'chat_shares_discovery_locale_cursor_idx',
        columns: [
          'status',
          'visibility',
          'safety_status',
          'index_eligible',
          'content_locale',
          { name: 'updated_at', direction: 'desc' },
          { name: 'id', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_shares',
        index: 'chat_shares_owner_user_id_idx',
        columns: ['owner_user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_shares',
        index: 'chat_shares_public_share_id_key',
        columns: ['public_share_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_shares',
        index: 'chat_shares_thread_id_key',
        columns: ['thread_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_threads',
        index: 'chat_threads_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_threads',
        index: 'chat_threads_user_id_branch_root_thread_id_idx',
        columns: ['user_id', 'branch_root_thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_threads',
        index: 'chat_threads_user_id_branched_from_thread_id_idx',
        columns: ['user_id', 'branched_from_thread_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_threads',
        index: 'chat_threads_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_threads',
        index: 'chat_threads_user_id_origin_idx',
        columns: ['user_id', 'origin'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_turn_charges',
        index: 'chat_turn_charges_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_delivery_records',
        index: 'file_delivery_records_file_id_provider_model_idx',
        columns: ['file_id', 'provider', 'model'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_delivery_records',
        index: 'file_delivery_records_message_id_idx',
        columns: ['message_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_delivery_records',
        index: 'file_delivery_records_thread_id_file_id_idx',
        columns: ['thread_id', 'file_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'message_attachments',
        index: 'message_attachments_message_id_idx',
        columns: ['message_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payg_pending_finalizes',
        index: 'payg_pending_finalizes_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'prompt_templates',
        index: 'prompt_templates_user_id_is_favorite_idx',
        columns: ['user_id', 'is_favorite'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'prompt_templates',
        index: 'prompt_templates_user_id_updated_at_idx',
        columns: ['user_id', 'updated_at'],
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
      this.createIndex({
        schema: 'public',
        table: 'video_story_refunds',
        index: 'video_story_refunds_state_created_at_idx',
        columns: ['state', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'video_story_refunds',
        index: 'video_story_refunds_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_background_runs',
        foreignKey: {
          name: 'chat_background_runs_thread_id_fkey',
          columns: ['thread_id'],
          references: { schema: 'public', table: 'chat_threads', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_messages',
        foreignKey: {
          name: 'chat_messages_thread_id_fkey',
          columns: ['thread_id'],
          references: { schema: 'public', table: 'chat_threads', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_share_message_assets',
        foreignKey: {
          name: 'chat_share_message_assets_chat_share_message_id_fkey',
          columns: ['chat_share_message_id'],
          references: { schema: 'public', table: 'chat_share_messages', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_share_messages',
        foreignKey: {
          name: 'chat_share_messages_chat_share_id_fkey',
          columns: ['chat_share_id'],
          references: { schema: 'public', table: 'chat_shares', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'file_delivery_records',
        foreignKey: {
          name: 'file_delivery_records_message_id_fkey',
          columns: ['message_id'],
          references: { schema: 'public', table: 'chat_messages', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'message_attachments',
        foreignKey: {
          name: 'message_attachments_message_id_fkey',
          columns: ['message_id'],
          references: { schema: 'public', table: 'chat_messages', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: "function keep_answer_pictures()",
        label: "Create function keep_answer_pictures()",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'keep_answer_pictures')` }],
        execute: [{ description: 'create it', sql: `CREATE OR REPLACE FUNCTION public.keep_answer_pictures()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF jsonb_typeof(OLD."metadata") = 'object' AND OLD."metadata" ? 'answerPictures'
     AND (NEW."metadata" IS NULL OR jsonb_typeof(NEW."metadata") <> 'object'
          OR NOT NEW."metadata" ? 'answerPictures'
          OR OLD."metadata" -> 'answerPictures' ->> 'state' <> 'WORKING') THEN
    NEW."metadata" := CASE WHEN jsonb_typeof(NEW."metadata") = 'object' THEN NEW."metadata" ELSE '{}'::jsonb END
      || jsonb_build_object('answerPictures', OLD."metadata" -> 'answerPictures');
  END IF;
  RETURN NEW;
END;
$function$
` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'keep_answer_pictures')` }],
      }),
      rawSql({
        id: "trigger chat_messages_keep_answer_pictures",
        label: "Create trigger chat_messages_keep_answer_pictures",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'chat_messages_keep_answer_pictures' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER chat_messages_keep_answer_pictures BEFORE UPDATE OF metadata ON public.chat_messages FOR EACH ROW EXECUTE FUNCTION keep_answer_pictures()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'chat_messages_keep_answer_pictures' AND NOT tgisinternal)` }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
