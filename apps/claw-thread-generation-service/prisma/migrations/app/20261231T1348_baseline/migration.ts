#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/44c48a9e89d2ecab11cc2cf47b4b73cdaa6b4c82cd92fbc0d7d5c307389409ee/contract';
import endContract from '../../snapshots/44c48a9e89d2ecab11cc2cf47b4b73cdaa6b4c82cd92fbc0d7d5c307389409ee/contract.json' with { type: 'json' };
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
        typeName: 'ThreadGenerationStage',
        members: [
          'SNAPSHOT',
          'RESEARCH',
          'AUTHOR_DRAFTS',
          'CONSENSUS',
          'JUDGE',
          'CRITIC',
          'REVISION',
          'READY_FOR_REVIEW',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ThreadGenerationStatus',
        members: ['QUEUED', 'RUNNING', 'WAITING_FOR_REVIEW', 'COMPLETED', 'FAILED', 'CANCELLED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_deleted_accounts',
        columns: [
          col('account_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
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
        ],
        constraints: [primaryKey(['account_hash'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_generation_attempts',
        columns: [
          col('attempt', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('finished_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('heartbeat_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('outcome', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('safe_error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('worker_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_generation_checkpoints',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('data', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('data_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('round', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('stage', '"ThreadGenerationStage"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ThreadGenerationStage' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_generation_jobs',
        columns: [
          col('attempt_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('budget_close_attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('budget_close_next_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('budget_close_status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('budget_closed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('budget_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('cancel_requested_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('correlation_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('dispatch_lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('evidence_bundle', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('evidence_bundle_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('evidence_version', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('failure_reported_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('failure_summary', 'character varying(400)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 400 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('lease_owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('owner_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('public_intent_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('public_intent_version', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('request', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('retried_from_job_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('round', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('safe_error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_snapshot', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('source_snapshot_hash', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('source_thread_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('spend_cap_micro_usd', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('spent_micro_credits', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('stage', '"ThreadGenerationStage"', {
            notNull: true,
            default: lit('SNAPSHOT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ThreadGenerationStage' } },
          }),
          col('status', '"ThreadGenerationStatus"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ThreadGenerationStatus' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_generation_steps',
        columns: [
          col('at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('duration_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('excerpt', 'character varying(1200)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 1200 } },
          }),
          col('http_status', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('outcome', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('provider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('role_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('role_kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('round', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('seq', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('stage', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_generation_worker_slots',
        columns: [
          col('heartbeat_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('job_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('slot_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('worker_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['slot_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_model_communications',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('evidence_bundle_hash', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('output_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('round', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('usage', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_revision_drafts',
        columns: [
          col('content', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('content_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('round', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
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
        table: 'thread_deleted_accounts',
        index: 'thread_deleted_accounts_event_id_key',
        columns: ['event_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_attempts',
        index: 'thread_generation_attempts_heartbeat_at_idx',
        columns: ['heartbeat_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_attempts',
        index: 'thread_generation_attempts_job_id_attempt_key',
        columns: ['job_id', 'attempt'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_checkpoints',
        index: 'thread_generation_checkpoints_job_id_stage_round_key',
        columns: ['job_id', 'stage', 'round'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_budget_close_sweep_idx',
        columns: ['status', 'budget_closed_at', 'budget_close_next_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_idempotency_key_key',
        columns: ['idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_owner_id_created_at_idx',
        columns: ['owner_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_owner_id_status_idx',
        columns: ['owner_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_retried_from_job_id_key',
        columns: ['retried_from_job_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_status_created_at_idx',
        columns: ['status', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_status_dispatch_lease_expires_at_idx',
        columns: ['status', 'dispatch_lease_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_status_failure_reported_at_idx',
        columns: ['status', 'failure_reported_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_status_lease_expires_at_idx',
        columns: ['status', 'lease_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_jobs',
        index: 'thread_generation_jobs_status_next_attempt_at_created_at_idx',
        columns: ['status', 'next_attempt_at', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_steps',
        index: 'thread_generation_steps_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_steps',
        index: 'thread_generation_steps_job_id_seq_key',
        columns: ['job_id', 'seq'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_worker_slots',
        index: 'thread_generation_worker_slots_job_id_key',
        columns: ['job_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_generation_worker_slots',
        index: 'thread_generation_worker_slots_lease_expires_at_idx',
        columns: ['lease_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_model_communications',
        index: 'thread_model_communications_job_id_role_round_key',
        columns: ['job_id', 'role', 'round'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_model_communications',
        index: 'thread_model_communications_job_id_round_role_idx',
        columns: ['job_id', 'round', 'role'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_revision_drafts',
        index: 'thread_revision_drafts_job_id_revision_key',
        columns: ['job_id', 'revision'],
        extras: { unique: true },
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
        table: 'thread_generation_attempts',
        foreignKey: {
          name: 'thread_generation_attempts_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'thread_generation_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_generation_checkpoints',
        foreignKey: {
          name: 'thread_generation_checkpoints_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'thread_generation_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_generation_steps',
        foreignKey: {
          name: 'thread_generation_steps_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'thread_generation_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_model_communications',
        foreignKey: {
          name: 'thread_model_communications_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'thread_generation_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_revision_drafts',
        foreignKey: {
          name: 'thread_revision_drafts_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'thread_generation_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: 'seed.thread_generation_worker_slots',
        label: 'Insert the 12 built-in rows of "thread_generation_worker_slots"',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          { description: 'row 1', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-1', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 2', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-2', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 3', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-3', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 4', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-4', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 5', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-5', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 6', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-6', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 7', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-7', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 8', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-8', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 9', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-9', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 10', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-10', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 11', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-11', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
          { description: 'row 12', sql: `INSERT INTO thread_generation_worker_slots (slot_id, job_id, worker_id, lease_expires_at, heartbeat_at) VALUES ('threads-worker-12', NULL, NULL, NULL, NULL) ON CONFLICT DO NOTHING` },
        ],
        postcheck: [{ description: 'all rows there', sql: 'SELECT count(*) >= 12 FROM "thread_generation_worker_slots"' }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
