#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/4609bb78de262c40124c76c0b72377c69e7d651b560c3d2d5ee438a9f4b8a2b9/contract';
import endContract from '../../snapshots/4609bb78de262c40124c76c0b72377c69e7d651b560c3d2d5ee438a9f4b8a2b9/contract.json' with { type: 'json' };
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
        typeName: 'FixRequestState',
        members: ['PROPOSED', 'CLAIMED', 'PREPARED', 'REVIEWED', 'REJECTED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentEventType',
        members: ['TOOL_CALL', 'MODEL_CALL', 'RUN', 'EXTENSION', 'RECOVERY'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentOsFamily',
        members: ['WINDOWS', 'MACOS', 'LINUX', 'OTHER'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentOutcome',
        members: ['SUCCESS', 'FAILURE', 'CANCELLED', 'TIMEOUT'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentQuarantineReason',
        members: [
          'SECRET_DETECTED',
          'ENCODED_BLOB',
          'CODE_OR_PROMPT_CONTENT',
          'ACTION_REQUEST',
          'HIDDEN_CONTENT',
          'SANITIZER_FAILED',
          'UNCORROBORATED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentSeverity',
        members: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentState',
        members: ['RECEIVED', 'VALIDATED', 'QUARANTINED', 'GROUPED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'IncidentTrustStatus',
        members: ['VALIDATED', 'QUARANTINED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'InstallationKeyStatus',
        members: ['ACTIVE', 'ROTATED', 'REVOKED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'fix_requests',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('changed_files', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('claim_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('claim_token_hash', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('incident_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('runner_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('state', '"FixRequestState"', {
            notNull: true,
            default: lit('PROPOSED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FixRequestState' } },
          }),
          col('summary', 'character varying(4000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 4000 } },
          }),
          col('summary_flagged', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'fix_spend',
        columns: [
          col('day', 'character varying(10)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 10 } },
          }),
          col('reserved_cents', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['day'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'incident_audit',
        columns: [
          col('action', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('actor_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('after', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('before', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'character varying(500)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('target', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'incident_config',
        columns: [
          col('key', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['key'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'incident_counters',
        columns: [
          col('count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('day', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('fingerprint', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('outcome', '"IncidentOutcome"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentOutcome' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'incident_events',
        columns: [
          col('attempt', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('backend_version', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('batch_hash', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('consent_category', 'character varying(32)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('content_hash', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('elapsed_bucket', 'character varying(32)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('error_code', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('event_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('event_type', '"IncidentEventType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentEventType' } },
          }),
          col('evidence_ref', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('extension_version', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('grouped_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('incident_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('installation_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('key_id', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('log_tail', 'character varying(8000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 8000 } },
          }),
          col('mismatch_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('model_id', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('observed_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('operation_class', 'character varying(32)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('os_family', '"IncidentOsFamily"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentOsFamily' } },
          }),
          col('outcome', '"IncidentOutcome"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentOutcome' } },
          }),
          col('policy_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('provider_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('quarantine_reason', '"IncidentQuarantineReason"', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'IncidentQuarantineReason' },
            },
          }),
          col('received_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('recovery_result', 'character varying(32)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('retryable', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('run_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('sanitized_message', 'character varying(4000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 4000 } },
          }),
          col('sanitizer_flags', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('schema_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('sequence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('session_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('severity_hint', '"IncidentSeverity"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentSeverity' } },
          }),
          col('span_id', 'character varying(16)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 16 } },
          }),
          col('stack_fingerprint', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('step_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('tool_call_id', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('tool_name', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('tool_version', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('trace_id', 'character varying(32)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 32 } },
          }),
          col('trust_status', '"IncidentTrustStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentTrustStatus' } },
          }),
          col('user_id', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
        ],
        constraints: [primaryKey(['event_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'incidents',
        columns: [
          col('affected_versions', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('component', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('fingerprint', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('first_seen_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_seen_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('severity', '"IncidentSeverity"', {
            notNull: true,
            default: lit('LOW'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentSeverity' } },
          }),
          col('state', '"IncidentState"', {
            notNull: true,
            default: lit('GROUPED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'IncidentState' } },
          }),
          col('version', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'installation_keys',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('grace_ends_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('installation_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('public_key', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('revoked_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('rotated_from_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"InstallationKeyStatus"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'InstallationKeyStatus' } },
          }),
          col('user_id', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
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
        table: 'fix_requests',
        index: 'fix_requests_incident_id_key',
        columns: ['incident_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'fix_requests',
        index: 'fix_requests_state_created_at_idx',
        columns: ['state', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_audit',
        index: 'incident_audit_action_at_idx',
        columns: ['action', 'at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_audit',
        index: 'incident_audit_actor_id_idx',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_audit',
        index: 'incident_audit_at_idx',
        columns: ['at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_counters',
        index: 'incident_counters_day_fingerprint_outcome_key',
        columns: ['day', 'fingerprint', 'outcome'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_events',
        index: 'incident_events_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_events',
        index: 'incident_events_grouped_at_received_at_idx',
        columns: ['grouped_at', 'received_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_events',
        index: 'incident_events_incident_id_idx',
        columns: ['incident_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_events',
        index: 'incident_events_trust_status_received_at_idx',
        columns: ['trust_status', 'received_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_events',
        index: 'incident_events_user_id_received_at_idx',
        columns: ['user_id', 'received_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_fingerprint_component_version_key',
        columns: ['fingerprint', 'component', 'version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_last_seen_at_idx',
        columns: ['last_seen_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_state_last_seen_at_idx',
        columns: ['state', 'last_seen_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'installation_keys',
        index: 'installation_keys_public_key_key',
        columns: ['public_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'installation_keys',
        index: 'installation_keys_rotated_from_id_key',
        columns: ['rotated_from_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'installation_keys',
        index: 'installation_keys_user_id_installation_id_idx',
        columns: ['user_id', 'installation_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'installation_keys',
        index: 'installation_keys_user_id_status_idx',
        columns: ['user_id', 'status'],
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
        table: 'fix_requests',
        foreignKey: {
          name: 'fix_requests_incident_id_fkey',
          columns: ['incident_id'],
          references: { schema: 'public', table: 'incidents', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'incident_events',
        foreignKey: {
          name: 'incident_events_incident_id_fkey',
          columns: ['incident_id'],
          references: { schema: 'public', table: 'incidents', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'installation_keys',
        foreignKey: {
          name: 'installation_keys_rotated_from_id_fkey',
          columns: ['rotated_from_id'],
          references: { schema: 'public', table: 'installation_keys', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: "function incident_audit_append_only()",
        label: "Create function incident_audit_append_only()",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'incident_audit_append_only')` }],
        execute: [{ description: 'create it', sql: `CREATE OR REPLACE FUNCTION public.incident_audit_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW."actor_id" IS NULL
           AND NEW."id" = OLD."id"
           AND NEW."action" = OLD."action"
           AND NEW."target" = OLD."target"
           AND NEW."at" = OLD."at"
           AND NEW."before" IS NOT DISTINCT FROM OLD."before"
           AND NEW."after" IS NOT DISTINCT FROM OLD."after"
           AND NEW."reason" IS NOT DISTINCT FROM OLD."reason" THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'incident_audit is append-only';
END;
$function$
` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'incident_audit_append_only')` }],
      }),
      rawSql({
        id: "fix_requests_one_claimed_idx",
        label: "Create index \"fix_requests_one_claimed_idx\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'fix_requests_one_claimed_idx')` }],
        execute: [{ description: 'create it', sql: `CREATE UNIQUE INDEX fix_requests_one_claimed_idx ON fix_requests USING btree (state) WHERE (state = 'CLAIMED'::"FixRequestState")` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'fix_requests_one_claimed_idx')` }],
      }),
      rawSql({
        id: "trigger incident_audit_append_only_row",
        label: "Create trigger incident_audit_append_only_row",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'incident_audit_append_only_row' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER incident_audit_append_only_row BEFORE DELETE OR UPDATE ON public.incident_audit FOR EACH ROW EXECUTE FUNCTION incident_audit_append_only()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'incident_audit_append_only_row' AND NOT tgisinternal)` }],
      }),
      rawSql({
        id: "trigger incident_audit_append_only_truncate",
        label: "Create trigger incident_audit_append_only_truncate",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'incident_audit_append_only_truncate' AND NOT tgisinternal)` }],
        execute: [{ description: 'create it', sql: `CREATE TRIGGER incident_audit_append_only_truncate BEFORE TRUNCATE ON public.incident_audit FOR EACH STATEMENT EXECUTE FUNCTION incident_audit_append_only()` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'incident_audit_append_only_truncate' AND NOT tgisinternal)` }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
