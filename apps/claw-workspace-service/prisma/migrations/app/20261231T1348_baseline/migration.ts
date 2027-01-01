#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/383631e75b2695ade2ecc69599e3f0d761ec5d5803835c1200daa338f8c445b8/contract';
import endContract from '../../snapshots/383631e75b2695ade2ecc69599e3f0d761ec5d5803835c1200daa338f8c445b8/contract.json' with { type: 'json' };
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
        typeName: 'AiActionPolicyKind',
        members: ['DENY', 'ALLOW', 'AUTO_APPROVE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AiActionQueueStatus',
        members: [
          'PENDING_APPROVAL',
          'AUTO_APPROVED',
          'APPROVED',
          'REJECTED',
          'EXECUTING',
          'EXECUTED',
          'FAILED',
          'EXPIRED',
          'EDITED',
          'DENIED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AiActionRiskLabel',
        members: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AutoSuggestRunStatus',
        members: ['RUNNING', 'COMPLETED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'DigestScope',
        members: ['DAILY', 'WEEKLY'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'FileDeliveryState',
        members: ['SENDING', 'SENT', 'UNCERTAIN'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ImplPromptHandoffMode',
        members: ['CHAT', 'AGENT', 'CLIPBOARD'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ImplPromptHandoffStatus',
        members: ['PENDING', 'DELIVERED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceActionStatus',
        members: [
          'PENDING_APPROVAL',
          'APPROVED',
          'REJECTED',
          'EXECUTING',
          'EXECUTED',
          'FAILED',
          'EXPIRED',
          'EDITED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceActionType',
        members: [
          'CREATE_ISSUE',
          'CREATE_ISSUE_COMMENT',
          'CREATE_PR_DESCRIPTION',
          'CREATE_TICKET',
          'ADD_TICKET_COMMENT',
          'SEND_SLACK_MESSAGE',
          'SEND_EMAIL',
          'REPLY_EMAIL',
          'UPDATE_JIRA_ISSUE',
          'COMMENT_JIRA',
          'COMMENT_PR',
          'APPROVE_PR',
          'ADD_PR_SUGGESTION',
          'SEND_SLACK',
          'REPLY_SLACK',
          'EDIT_CONFLUENCE',
          'CREATE_CONFLUENCE',
          'UPLOAD_DRIVE',
          'MOVE_DRIVE',
          'CREATE_USER_STORY_FROM_FIGMA',
          'CREATE_JIRA_FROM_FIGMA',
          'POST_FIGMA_COMMENT',
          'CREATE_MR_COMMENT',
          'APPROVE_MR',
          'CREATE_GITLAB_ISSUE',
          'COMMENT_GITLAB_ISSUE',
          'UPDATE_MR_DESCRIPTION',
          'CREATE_PR_COMMENT_BB',
          'APPROVE_PR_BB',
          'CREATE_BITBUCKET_ISSUE',
          'UPLOAD_ONEDRIVE',
          'MOVE_ONEDRIVE',
          'UPLOAD_SHAREPOINT',
          'CREATE_SHAREPOINT_LIST_ITEM',
          'UPDATE_SHAREPOINT_LIST_ITEM',
          'CREATE_CLICKUP_TASK',
          'UPDATE_CLICKUP_TASK',
          'COMMENT_CLICKUP_TASK',
          'CREATE_DRAFT',
          'ADD_MR_SUGGESTION',
          'ADD_MR_IMAGE_COMMENT',
          'CREATE_GOOGLE_CALENDAR_EVENT',
          'CREATE_OUTLOOK_CALENDAR_EVENT',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceChainRunStatus',
        members: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceChainStepErrorClass',
        members: [
          'TRANSIENT',
          'AUTH',
          'RATE_LIMIT',
          'VALIDATION',
          'PERMISSION',
          'CONFLICT',
          'PERMANENT',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceChainStepStatus',
        members: ['PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceConnectorAccessLevel',
        members: ['READ_ONLY', 'AI_ACTIONS', 'FULL'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceConnectorStatus',
        members: ['CONNECTED', 'DEGRADED', 'DISCONNECTED', 'PENDING_AUTH', 'UNKNOWN', 'PAUSED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceEventProcessingStatus',
        members: ['PENDING', 'PROCESSED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceObjectType',
        members: [
          'REPOSITORY',
          'ISSUE',
          'PULL_REQUEST',
          'MESSAGE',
          'CHANNEL',
          'DOCUMENT',
          'FILE',
          'TICKET',
          'COMMENT',
          'USER',
          'PROJECT',
          'EMAIL',
          'MEETING_NOTE',
          'SPREADSHEET',
          'MEETING',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspacePermissionLevel',
        members: ['READ', 'WRITE', 'ADMIN'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceProvider',
        members: [
          'GITHUB',
          'GITLAB',
          'BITBUCKET',
          'SLACK',
          'JIRA',
          'CONFLUENCE',
          'FIGMA',
          'CLICKUP',
          'GOOGLE_DRIVE',
          'GMAIL',
          'MICROSOFT_SHAREPOINT',
          'MICROSOFT_ONEDRIVE',
          'GOOGLE_CALENDAR',
          'OUTLOOK_CALENDAR',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceProviderAppConfigStatus',
        members: ['DRAFT', 'READY', 'DISABLED', 'INVALID'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceProviderAuthMode',
        members: ['OAUTH2', 'PAT', 'BASIC', 'SERVICE_ACCOUNT', 'NONE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceProviderDefinitionStatus',
        members: ['ACTIVE', 'BETA', 'DEPRECATED', 'DISABLED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'WorkspaceSyncStatus',
        members: ['RUNNING', 'COMPLETED', 'FAILED', 'PARTIAL'],
      }),
      this.createTable({
        schema: 'public',
        table: 'ai_action_approval_queue',
        columns: [
          col('action_kind', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('connector_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('draft_payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('edited_payload', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('error_message', 'character varying(2000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2000 } },
          }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generated_by', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('matched_policy_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('matched_policy_name', 'character varying(256)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 256 } },
          }),
          col('provider', '"WorkspaceProvider"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('rejection_reason', 'character varying(1000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 1000 } },
          }),
          col('risk_label', '"AiActionRiskLabel"', {
            notNull: true,
            default: lit('LOW'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AiActionRiskLabel' } },
          }),
          col('risk_reasons', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('risk_score', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('source_object_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"AiActionQueueStatus"', {
            notNull: true,
            default: lit('PENDING_APPROVAL'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AiActionQueueStatus' } },
          }),
          col('status_changed_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('workspace_action_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ai_action_policies',
        columns: [
          col('action_kind_regex', 'text', {
            notNull: true,
            default: lit('.*'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_system_default', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('kind', '"AiActionPolicyKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AiActionPolicyKind' } },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('priority', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('provider_regex', 'text', {
            notNull: true,
            default: lit('.*'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('require_reason', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('risk_max_label', '"AiActionRiskLabel"', {
            notNull: true,
            default: lit('LOW'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AiActionRiskLabel' } },
          }),
          col('risk_max_score', 'int4', {
            notNull: true,
            default: lit(30),
            codecRef: { codecId: 'pg/int4@1' },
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
        table: 'auto_suggest_runs',
        columns: [
          col('candidate_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('duration_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('error_message', 'character varying(2000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2000 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_type', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"AutoSuggestRunStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AutoSuggestRunStatus' } },
          }),
          col('suggestions_created', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'digest_snapshots',
        columns: [
          col('action_item_suggestion_ids', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('duration_ms', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('generated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_used', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('scope', '"DigestScope"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DigestScope' } },
          }),
          col('sections', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('snapshot_date', 'date', {
            notNull: true,
            codecRef: { codecId: 'pg/date-string@1' },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'file_delivery_receipts',
        columns: [
          col('channel', 'character varying(16)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 16 } },
          }),
          col('connector_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('request_id', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('state', '"FileDeliveryState"', {
            notNull: true,
            default: lit('SENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'FileDeliveryState' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'impl_prompt_handoffs',
        columns: [
          col('brief_snippet', 'character varying(1024)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 1024 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('delivered_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mode', '"ImplPromptHandoffMode"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ImplPromptHandoffMode' } },
          }),
          col('source_queue_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('status', '"ImplPromptHandoffStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ImplPromptHandoffStatus' } },
          }),
          col('target_terminal_command_id', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('target_thread_id', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'suggestion_deduplication',
        columns: [
          col('action_kind', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_type', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('source_object_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('suggested_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'suggestion_trigger_rules',
        columns: [
          col('action_kind_to_suggest', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('content_regex', 'text', {
            notNull: true,
            default: lit('.*'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('event_type', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_system_default', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('per_rule_budget_per_hour', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('priority', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('provider_regex', 'text', {
            notNull: true,
            default: lit('.*'),
            codecRef: { codecId: 'pg/text@1' },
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
        table: 'user_automation_preferences',
        columns: [
          col('action_kind', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('auto_approve_below_risk_score', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('per_day_budget', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('providers', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'user_digest_preferences',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('daily_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('daily_hour_local', 'int2', {
            notNull: true,
            default: lit(8),
            codecRef: { codecId: 'pg/int2@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_daily_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('last_weekly_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('providers', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('timezone', 'character varying(64)', {
            notNull: true,
            default: lit('UTC'),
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
          col('weekly_day_of_week', 'int2', {
            notNull: true,
            default: lit(5),
            codecRef: { codecId: 'pg/int2@1' },
          }),
          col('weekly_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('weekly_hour_local', 'int2', {
            notNull: true,
            default: lit(8),
            codecRef: { codecId: 'pg/int2@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'user_email_signatures',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_default', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'character varying(120)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'user_email_templates',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_default', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'character varying(120)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
          }),
          col('subject', 'character varying(500)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 500 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'webhook_deliveries',
        columns: [
          col('body_bytes', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('connector_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('error_message', 'character varying(2000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2000 } },
          }),
          col('event_type', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('external_delivery_id', 'character varying(256)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 256 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ip_address', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('processed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('publish_failed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('raw_payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('signature', 'character varying(512)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 512 } },
          }),
          col('signature_valid', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_actions',
        columns: [
          col('action_type', '"WorkspaceActionType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceActionType' } },
          }),
          col('bulk_group_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('draft_history', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('error_message', 'character varying(2000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2000 } },
          }),
          col('executed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generated_by', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('rejection_reason', 'character varying(1000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 1000 } },
          }),
          col('requested_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('result', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('retry_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('reviewed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reviewed_by', 'character varying(128)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('source_fetched_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('source_object_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"WorkspaceActionStatus"', {
            notNull: true,
            default: lit('PENDING_APPROVAL'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceActionStatus' } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_chain_run_steps',
        columns: [
          col('action_type', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('error_class', '"WorkspaceChainStepErrorClass"', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceChainStepErrorClass' },
            },
          }),
          col('finished_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('resolved_payload', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"WorkspaceChainStepStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceChainStepStatus' },
            },
          }),
          col('step_id', 'character varying(120)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
          }),
          col('step_index', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_chain_runs',
        columns: [
          col('chain_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('dsl_snapshot', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('finished_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"WorkspaceChainRunStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceChainRunStatus' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('was_resumed', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_chain_templates',
        columns: [
          col('category', 'character varying(60)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 60 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('dsl_template', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key', 'character varying(80)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 80 } },
          }),
          col('name', 'character varying(160)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 160 } },
          }),
          col('required_providers', '"WorkspaceProvider"[]', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProvider' },
              many: true,
            },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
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
        table: 'workspace_chains',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('dsl', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'character varying(160)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 160 } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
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
        table: 'workspace_connector_grant_audit_logs',
        columns: [
          col('access_level', '"WorkspaceConnectorAccessLevel"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceConnectorAccessLevel' },
            },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('granted_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('granted_by', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('grantee_user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revoked_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('revoked_by', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_connector_grants',
        columns: [
          col('access_level', '"WorkspaceConnectorAccessLevel"', {
            notNull: true,
            default: lit('AI_ACTIONS'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceConnectorAccessLevel' },
            },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('granted_by', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'character varying(128)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 128 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_connectors',
        columns: [
          col('auth_mode', '"WorkspaceProviderAuthMode"', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProviderAuthMode' },
            },
          }),
          col('backfill_window_days', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('circuit_state', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('delta_token', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('encrypted_tokens', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last_auth_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('last_run_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('last_sync_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('last_tick_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('object_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('pause_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('paused_at', 'timestamptz(6)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('permission_level', '"WorkspacePermissionLevel"', {
            notNull: true,
            default: lit('READ'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspacePermissionLevel' },
            },
          }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('provider_app_config_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('rate_limit_state', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('scopes', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('status', '"WorkspaceConnectorStatus"', {
            notNull: true,
            default: lit('PENDING_AUTH'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceConnectorStatus' },
            },
          }),
          col('status_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sync_interval_seconds', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('token_version', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('webhook_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_events',
        columns: [
          col('connector_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('correlation_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('event_type', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'character varying(320)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 320 } },
          }),
          col('occurred_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('payload_hash', 'character varying(64)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('processing_error', 'character varying(2000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2000 } },
          }),
          col('processing_status', '"WorkspaceEventProcessingStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceEventProcessingStatus' },
            },
          }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('received_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('resource_external_id', 'character varying(256)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 256 } },
          }),
          col('resource_type', '"WorkspaceObjectType"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceObjectType' } },
          }),
          col('schema_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('source_delivery_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_health_events',
        columns: [
          col('checked_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('latency_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('status', '"WorkspaceConnectorStatus"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceConnectorStatus' },
            },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_object_links',
        columns: [
          col('confidence', 'float8', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('external_ref', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('link_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_object_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('target_object_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_objects',
        columns: [
          col('author_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('external_created_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('external_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('external_updated_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('metadata', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"WorkspaceObjectType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceObjectType' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        columns: [
          col('auth_mode', '"WorkspaceProviderAuthMode"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProviderAuthMode' },
            },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('definition_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('encrypted_secret', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_validated_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('public_config', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('scopes', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('secret_version', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('status', '"WorkspaceProviderAppConfigStatus"', {
            notNull: true,
            default: lit('DRAFT'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProviderAppConfigStatus' },
            },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('validation_error', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_provider_definitions',
        columns: [
          col('adapter_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('auth_modes', '"WorkspaceProviderAuthMode"[]', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProviderAuthMode' },
              many: true,
            },
          }),
          col('capabilities', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('config_schema', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('default_auth_mode', '"WorkspaceProviderAuthMode"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProviderAuthMode' },
            },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('display_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('docs_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('icon_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('status', '"WorkspaceProviderDefinitionStatus"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceProviderDefinitionStatus' },
            },
          }),
          col('supported_actions', '"WorkspaceActionType"[]', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceActionType' },
              many: true,
            },
          }),
          col('supported_objects', '"WorkspaceObjectType"[]', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'WorkspaceObjectType' },
              many: true,
            },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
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
        table: 'workspace_sync_cadence_defaults',
        columns: [
          col('backfill_window_days', 'int4', {
            notNull: true,
            default: lit(30),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('interval_seconds', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('native_cursor_kind', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('priority', 'int4', {
            notNull: true,
            default: lit(50),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('provider', '"WorkspaceProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceProvider' } },
          }),
          col('supports_delta_sync', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_webhook_sync', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
        ],
        constraints: [primaryKey(['provider'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'workspace_sync_runs',
        columns: [
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('cursor_after', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('cursor_before', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('delta_token_in', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('delta_token_out', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('duration_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_delta', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_dry_run', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('object_type', '"WorkspaceObjectType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceObjectType' } },
          }),
          col('objects_failed', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('objects_found', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('objects_synced', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('retry_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('run_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"WorkspaceSyncStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'WorkspaceSyncStatus' } },
          }),
          col('triggered_by', 'text', {
            notNull: true,
            default: lit('manual'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_approval_queue',
        index: 'ai_action_approval_queue_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_approval_queue',
        index: 'ai_action_approval_queue_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_approval_queue',
        index: 'ai_action_approval_queue_status_expires_at_idx',
        columns: ['status', 'expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_approval_queue',
        index: 'ai_action_approval_queue_user_id_status_idx',
        columns: ['user_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_approval_queue',
        index: 'ai_action_approval_queue_workspace_action_id_key',
        columns: ['workspace_action_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_policies',
        index: 'ai_action_policies_is_active_priority_idx',
        columns: ['is_active', 'priority'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_policies',
        index: 'ai_action_policies_kind_idx',
        columns: ['kind'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ai_action_policies',
        index: 'ai_action_policies_name_key',
        columns: ['name'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'auto_suggest_runs',
        index: 'auto_suggest_runs_job_type_started_at_idx',
        columns: ['job_type', 'started_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'auto_suggest_runs',
        index: 'auto_suggest_runs_status_started_at_idx',
        columns: ['status', 'started_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'digest_snapshots',
        index: 'digest_snapshots_user_scope_date_key',
        columns: ['user_id', 'scope', 'snapshot_date'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'digest_snapshots',
        index: 'digest_snapshots_user_scope_idx',
        columns: ['user_id', 'scope'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'file_delivery_receipts',
        index: 'file_delivery_receipts_user_id_request_id_key',
        columns: ['user_id', 'request_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'impl_prompt_handoffs',
        index: 'impl_prompt_handoffs_source_queue_id_idx',
        columns: ['source_queue_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'impl_prompt_handoffs',
        index: 'impl_prompt_handoffs_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'impl_prompt_handoffs',
        index: 'impl_prompt_handoffs_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'suggestion_deduplication',
        index: 'suggestion_deduplication_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'suggestion_deduplication',
        index: 'suggestion_deduplication_user_id_source_object_id_action_ki_key',
        columns: ['user_id', 'source_object_id', 'action_kind'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'suggestion_trigger_rules',
        index: 'suggestion_trigger_rules_event_type_idx',
        columns: ['event_type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'suggestion_trigger_rules',
        index: 'suggestion_trigger_rules_is_active_priority_idx',
        columns: ['is_active', 'priority'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'suggestion_trigger_rules',
        index: 'suggestion_trigger_rules_name_key',
        columns: ['name'],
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
      this.createIndex({
        schema: 'public',
        table: 'user_automation_preferences',
        index: 'user_automation_preferences_user_id_action_kind_key',
        columns: ['user_id', 'action_kind'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'user_automation_preferences',
        index: 'user_automation_preferences_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'user_digest_preferences',
        index: 'user_digest_preferences_user_id_key',
        columns: ['user_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'user_email_signatures',
        index: 'user_email_signatures_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'user_email_signatures',
        index: 'user_email_signatures_user_id_name_key',
        columns: ['user_id', 'name'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'user_email_templates',
        index: 'user_email_templates_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'user_email_templates',
        index: 'user_email_templates_user_id_name_key',
        columns: ['user_id', 'name'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_deliveries',
        index: 'webhook_deliveries_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_deliveries',
        index: 'webhook_deliveries_provider_created_at_idx',
        columns: ['provider', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_deliveries',
        index: 'webhook_deliveries_provider_external_delivery_id_key',
        columns: ['provider', 'external_delivery_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_deliveries',
        index: 'webhook_deliveries_publish_failed_at_idx',
        columns: ['publish_failed_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'webhook_deliveries',
        index: 'webhook_deliveries_signature_valid_created_at_idx',
        columns: ['signature_valid', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_actions',
        index: 'workspace_actions_bulk_group_idx',
        columns: ['bulk_group_id'],
        extras: { where: sql`(bulk_group_id IS NOT NULL)` },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_actions',
        index: 'workspace_actions_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_actions',
        index: 'workspace_actions_requested_at_idx',
        columns: ['requested_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_actions',
        index: 'workspace_actions_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_actions',
        index: 'workspace_actions_user_id_idempotency_key_key',
        columns: ['user_id', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_actions',
        index: 'workspace_actions_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_chain_run_steps',
        index: 'workspace_chain_run_steps_run_id_idx',
        columns: ['run_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_chain_runs',
        index: 'workspace_chain_runs_chain_id_idx',
        columns: ['chain_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_chain_runs',
        index: 'workspace_chain_runs_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_chain_templates',
        index: 'workspace_chain_templates_key_key',
        columns: ['key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_chains',
        index: 'workspace_chains_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_chains',
        index: 'workspace_chains_user_id_name_key',
        columns: ['user_id', 'name'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connector_grant_audit_logs',
        index: 'workspace_connector_grant_audit_logs_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connector_grant_audit_logs',
        index: 'workspace_connector_grant_audit_logs_grantee_user_id_idx',
        columns: ['grantee_user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connector_grants',
        index: 'workspace_connector_grants_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connector_grants',
        index: 'workspace_connector_grants_connector_id_user_id_key',
        columns: ['connector_id', 'user_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connector_grants',
        index: 'workspace_connector_grants_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connectors',
        index: 'workspace_connectors_is_enabled_idx',
        columns: ['is_enabled'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connectors',
        index: 'workspace_connectors_provider_app_config_id_idx',
        columns: ['provider_app_config_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connectors',
        index: 'workspace_connectors_provider_idx',
        columns: ['provider'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connectors',
        index: 'workspace_connectors_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_connectors',
        index: 'workspace_connectors_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_events',
        index: 'workspace_events_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_events',
        index: 'workspace_events_processing_status_idx',
        columns: ['processing_status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_events',
        index: 'workspace_events_provider_event_type_received_at_idx',
        columns: ['provider', 'event_type', 'received_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_events',
        index: 'workspace_events_provider_idempotency_key_key',
        columns: ['provider', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_events',
        index: 'workspace_events_source_delivery_id_idx',
        columns: ['source_delivery_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_health_events',
        index: 'workspace_health_events_checked_at_idx',
        columns: ['checked_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_health_events',
        index: 'workspace_health_events_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_object_links',
        index: 'workspace_object_links_source_object_id_idx',
        columns: ['source_object_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_object_links',
        index: 'workspace_object_links_target_object_id_idx',
        columns: ['target_object_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_objects',
        index: 'workspace_objects_connector_id_external_id_key',
        columns: ['connector_id', 'external_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_objects',
        index: 'workspace_objects_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_objects',
        index: 'workspace_objects_type_idx',
        columns: ['type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_objects',
        index: 'workspace_objects_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        index: 'workspace_provider_app_configs_definition_id_idx',
        columns: ['definition_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        index: 'workspace_provider_app_configs_provider_name_key',
        columns: ['provider', 'name'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        index: 'workspace_provider_app_configs_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_provider_definitions',
        index: 'workspace_provider_definitions_provider_key',
        columns: ['provider'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_provider_definitions',
        index: 'workspace_provider_definitions_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_sync_runs',
        index: 'workspace_sync_runs_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_sync_runs',
        index: 'workspace_sync_runs_connector_run_key_key',
        columns: ['connector_id', 'run_key'],
        extras: { where: sql`(run_key IS NOT NULL)`, unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_sync_runs',
        index: 'workspace_sync_runs_connector_started_idx',
        columns: ['connector_id', { name: 'started_at', direction: 'desc' }],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_sync_runs',
        index: 'workspace_sync_runs_started_at_idx',
        columns: ['started_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'workspace_sync_runs',
        index: 'workspace_sync_runs_status_idx',
        columns: ['status'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ai_action_approval_queue',
        foreignKey: {
          name: 'ai_action_approval_queue_matched_policy_id_fkey',
          columns: ['matched_policy_id'],
          references: { schema: 'public', table: 'ai_action_policies', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_actions',
        foreignKey: {
          name: 'workspace_actions_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'workspace_connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_chain_run_steps',
        foreignKey: {
          name: 'workspace_chain_run_steps_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'workspace_chain_runs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_chain_runs',
        foreignKey: {
          name: 'workspace_chain_runs_chain_id_fkey',
          columns: ['chain_id'],
          references: { schema: 'public', table: 'workspace_chains', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_connectors',
        foreignKey: {
          name: 'workspace_connectors_provider_app_config_id_fkey',
          columns: ['provider_app_config_id'],
          references: {
            schema: 'public',
            table: 'workspace_provider_app_configs',
            columns: ['id'],
          },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_health_events',
        foreignKey: {
          name: 'workspace_health_events_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'workspace_connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_object_links',
        foreignKey: {
          name: 'workspace_object_links_source_object_id_fkey',
          columns: ['source_object_id'],
          references: { schema: 'public', table: 'workspace_objects', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_object_links',
        foreignKey: {
          name: 'workspace_object_links_target_object_id_fkey',
          columns: ['target_object_id'],
          references: { schema: 'public', table: 'workspace_objects', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_objects',
        foreignKey: {
          name: 'workspace_objects_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'workspace_connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_provider_app_configs',
        foreignKey: {
          name: 'workspace_provider_app_configs_definition_id_fkey',
          columns: ['definition_id'],
          references: {
            schema: 'public',
            table: 'workspace_provider_definitions',
            columns: ['id'],
          },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'workspace_sync_runs',
        foreignKey: {
          name: 'workspace_sync_runs_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'workspace_connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: 'seed.workspace_sync_cadence_defaults',
        label: 'Insert the 12 built-in rows of "workspace_sync_cadence_defaults"',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          { description: 'row 1', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('SLACK', 60, 14, 30, false, true, 'slack-oldest', 'Phase 5 baseline; delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 2', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('GMAIL', 120, 30, 20, true, false, 'gmail-history', 'Phase 5 uses historyId delta', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 3', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('GITHUB', 180, 30, 25, true, true, 'github-etag+since', 'Phase 5 uses since= hybrid', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 4', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('JIRA', 300, 30, 35, true, true, 'jira-timestamp', 'Phase 5 uses updated>= JQL', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 5', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('GITLAB', 300, 30, 35, false, true, 'gitlab-updated-after', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 6', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('BITBUCKET', 300, 30, 35, false, true, 'bitbucket-updated-after', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 7', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('GOOGLE_DRIVE', 600, 30, 50, false, false, 'drive-page-token', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 8', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('MICROSOFT_ONEDRIVE', 600, 30, 50, false, false, 'drive-page-token', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 9', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('MICROSOFT_SHAREPOINT', 600, 30, 50, false, false, 'drive-page-token', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 10', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('CONFLUENCE', 600, 30, 45, false, false, 'confluence-version-when', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 11', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('CLICKUP', 600, 30, 50, false, true, 'clickup-updated-gt', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
          { description: 'row 12', sql: `INSERT INTO workspace_sync_cadence_defaults (provider, interval_seconds, backfill_window_days, priority, supports_delta_sync, supports_webhook_sync, native_cursor_kind, notes, updated_at) VALUES ('FIGMA', 900, 30, 60, false, true, 'figma-version', 'Delta added v1.5', CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING` },
        ],
        postcheck: [{ description: 'all rows there', sql: 'SELECT count(*) >= 12 FROM "workspace_sync_cadence_defaults"' }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
