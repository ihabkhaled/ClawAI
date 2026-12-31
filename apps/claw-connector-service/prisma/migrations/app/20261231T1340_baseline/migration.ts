#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/9fe5ab856931a5188ec3ca283f169f2155d54534e96ef1753ad49ff438c68435/contract';
import endContract from '../../snapshots/9fe5ab856931a5188ec3ca283f169f2155d54534e96ef1753ad49ff438c68435/contract.json' with { type: 'json' };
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
        typeName: 'ConnectorAuthType',
        members: ['API_KEY', 'OAUTH2', 'NONE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ConnectorModelEventType',
        members: ['KIND_CHANGED', 'UNEXPOSED_BY_SYNC'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ConnectorProvider',
        members: [
          'OPENAI',
          'ANTHROPIC',
          'GEMINI',
          'AWS_BEDROCK',
          'DEEPSEEK',
          'OLLAMA',
          'GROK',
          'LLAMACPP',
          'OPENROUTER',
          'GROQ',
          'CEREBRAS',
          'SAMBANOVA',
          'DEEPINFRA',
          'FIREWORKS',
          'TOGETHER',
          'MISTRAL',
          'MOONSHOT',
          'ZAI',
          'QWEN',
          'CLOUDFLARE',
          'VERCEL_AI_GATEWAY',
          'PERPLEXITY',
          'COHERE',
          'CUSTOM_OPENAI_COMPATIBLE',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ConnectorStatus',
        members: ['HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelExposure',
        members: ['UNEXPOSED', 'EXPOSED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelKind',
        members: [
          'CHAT',
          'EMBEDDING',
          'RERANKER',
          'TOOL',
          'AUDIO',
          'IMAGE',
          'VIDEO',
          'TRANSCRIPTION',
          'DECISION',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelLifecycle',
        members: ['ACTIVE', 'DEPRECATED', 'SUNSET', 'REMOVED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelSyncStatus',
        members: ['RUNNING', 'COMPLETED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelUsageTier',
        members: ['UNKNOWN', 'LOW', 'MEDIUM', 'HIGH', 'EXTRA_HIGH'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ProviderAdapterFamily',
        members: ['OPENAI_COMPATIBLE', 'CODE_MANAGED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'connector_health_events',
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
          col('status', '"ConnectorStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorStatus' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'connector_model_events',
        columns: [
          col('after_exposure', '"ModelExposure"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelExposure' } },
          }),
          col('after_kind', '"ModelKind"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelKind' } },
          }),
          col('before_exposure', '"ModelExposure"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelExposure' } },
          }),
          col('before_kind', '"ModelKind"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelKind' } },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"ConnectorModelEventType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorModelEventType' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'connector_models',
        columns: [
          col('audio_input_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('cached_audio_input_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('cached_input_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('display_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('effort_values', 'text[]', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('exposure', '"ModelExposure"', {
            notNull: true,
            default: lit('UNEXPOSED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelExposure' } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('image_output_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('input_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('kind', '"ModelKind"', {
            notNull: true,
            default: lit('CHAT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelKind' } },
          }),
          col('kind_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('last_seen_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('learned_max_output_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('learned_max_output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('lifecycle', '"ModelLifecycle"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelLifecycle' } },
          }),
          col('long_context_cached_input_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('long_context_input_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('long_context_output_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('long_context_threshold_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('max_context_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('max_output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('model_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output_usd_per_million', 'numeric(12,6)', {
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 12, scale: 6 },
            },
          }),
          col('prompt_caching', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('provider', '"ConnectorProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorProvider' } },
          }),
          col('supports_audio', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_streaming', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_structured_output', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_tools', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_video_input', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_vision', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('synced_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('unavailable_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('unavailable_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('usage_tier', '"ModelUsageTier"', {
            notNull: true,
            default: lit('UNKNOWN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelUsageTier' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'connector_provider_definitions',
        columns: [
          col('adapter_family', '"ProviderAdapterFamily"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ProviderAdapterFamily' } },
          }),
          col('api_key_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('auth_header_name', 'text', {
            notNull: true,
            default: lit('Authorization'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('auth_header_scheme', 'text', {
            notNull: true,
            default: lit('Bearer'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('auth_type', '"ConnectorAuthType"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorAuthType' } },
          }),
          col('capability_defaults', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('chat_completions_path', 'text', {
            notNull: true,
            default: lit('/chat/completions'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('connector_provider', '"ConnectorProvider"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorProvider' } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('default_base_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('default_is_pay_as_you_go', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('display_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('docs_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('ever_connected', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('has_free_tier', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('health_check_endpoint', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_built_in', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('models_endpoint', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('models_response_format', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('pricing_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('register_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('supports_native_tools', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('supports_vision', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('updated_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'connectors',
        columns: [
          col('account_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('auth_type', '"ConnectorAuthType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorAuthType' } },
          }),
          col('base_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('default_model_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('encrypted_config', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('encrypted_gateway_headers', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_enabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_pay_as_you_go', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', '"ConnectorProvider"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorProvider' } },
          }),
          col('provider_definition_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('region', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"ConnectorStatus"', {
            notNull: true,
            default: lit('UNKNOWN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ConnectorStatus' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('workspace_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'model_sync_runs',
        columns: [
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('connector_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('models_added', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('models_found', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('models_removed', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"ModelSyncStatus"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelSyncStatus' } },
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
        table: 'connector_health_events',
        index: 'connector_health_events_checked_at_idx',
        columns: ['checked_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_health_events',
        index: 'connector_health_events_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_model_events',
        index: 'connector_model_events_connector_id_model_key_created_at_idx',
        columns: ['connector_id', 'model_key', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_models',
        index: 'connector_models_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_models',
        index: 'connector_models_connector_id_model_key_key',
        columns: ['connector_id', 'model_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_models',
        index: 'connector_models_exposure_idx',
        columns: ['exposure'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_models',
        index: 'connector_models_lifecycle_idx',
        columns: ['lifecycle'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_models',
        index: 'connector_models_provider_idx',
        columns: ['provider'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_provider_definitions',
        index: 'connector_provider_definitions_adapter_family_is_active_idx',
        columns: ['adapter_family', 'is_active'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_provider_definitions',
        index: 'connector_provider_definitions_connector_provider_key',
        columns: ['connector_provider'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_provider_definitions',
        index: 'connector_provider_definitions_is_active_updated_at_idx',
        columns: ['is_active', 'updated_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connector_provider_definitions',
        index: 'connector_provider_definitions_key_key',
        columns: ['key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'connectors',
        index: 'connectors_is_enabled_idx',
        columns: ['is_enabled'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connectors',
        index: 'connectors_provider_definition_id_idx',
        columns: ['provider_definition_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connectors',
        index: 'connectors_provider_idx',
        columns: ['provider'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'connectors',
        index: 'connectors_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_sync_runs',
        index: 'model_sync_runs_connector_id_idx',
        columns: ['connector_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_sync_runs',
        index: 'model_sync_runs_status_idx',
        columns: ['status'],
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
        table: 'connector_health_events',
        foreignKey: {
          name: 'connector_health_events_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'connector_model_events',
        foreignKey: {
          name: 'connector_model_events_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'connector_models',
        foreignKey: {
          name: 'connector_models_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'connectors',
        foreignKey: {
          name: 'connectors_provider_definition_id_fkey',
          columns: ['provider_definition_id'],
          references: {
            schema: 'public',
            table: 'connector_provider_definitions',
            columns: ['id'],
          },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'model_sync_runs',
        foreignKey: {
          name: 'model_sync_runs_connector_id_fkey',
          columns: ['connector_id'],
          references: { schema: 'public', table: 'connectors', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: 'seed.connector_provider_definitions',
        label: 'Insert the 23 built-in rows of "connector_provider_definitions"',
        operationClass: 'data',
        target: { id: 'postgres' },
        precheck: [],
        execute: [
          { description: 'row 1', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-openai', 'OPENAI', 'OpenAI', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'OPENAI', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 2', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-anthropic', 'ANTHROPIC', 'Anthropic', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'ANTHROPIC', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 3', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-gemini', 'GEMINI', 'Google Gemini', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'GEMINI', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 4', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-aws-bedrock', 'AWS_BEDROCK', 'AWS Bedrock', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'AWS_BEDROCK', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 5', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-deepseek', 'DEEPSEEK', 'DeepSeek', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'DEEPSEEK', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 6', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-ollama', 'OLLAMA', 'Ollama', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, false, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'OLLAMA', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 7', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-grok', 'GROK', 'Grok (xAI)', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'GROK', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 8', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-llamacpp', 'LLAMACPP', 'llama.cpp', NULL, 'CODE_MANAGED', NULL, NULL, NULL, NULL, NULL, false, false, NULL, NULL, NULL, NULL, false, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'LLAMACPP', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 9', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-openrouter', 'OPENROUTER', 'OpenRouter', NULL, 'OPENAI_COMPATIBLE', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/api/v1/models', 'OPENAI_LIST', 'https://openrouter.ai/api/v1/key', 'API_KEY', true, false, 'https://openrouter.ai/sign-up', 'https://openrouter.ai/settings/keys', 'https://openrouter.ai/models', 'https://openrouter.ai/docs', true, true, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'OPENROUTER', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 10', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-groq', 'GROQ', 'Groq', NULL, 'OPENAI_COMPATIBLE', 'https://api.groq.com/openai/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://console.groq.com', 'https://console.groq.com/keys', 'https://groq.com/pricing', 'https://console.groq.com/docs', true, true, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'GROQ', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 11', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-cerebras', 'CEREBRAS', 'Cerebras Inference', NULL, 'OPENAI_COMPATIBLE', 'https://api.cerebras.ai/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://cloud.cerebras.ai', 'https://cloud.cerebras.ai', 'https://www.cerebras.ai/pricing', 'https://inference-docs.cerebras.ai', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'CEREBRAS', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 12', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-sambanova', 'SAMBANOVA', 'SambaNova Cloud', NULL, 'OPENAI_COMPATIBLE', 'https://api.sambanova.ai/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://cloud.sambanova.ai', 'https://cloud.sambanova.ai/apis', 'https://cloud.sambanova.ai/plans/pricing', 'https://docs.sambanova.ai', true, true, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'SAMBANOVA', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 13', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-deepinfra', 'DEEPINFRA', 'DeepInfra', NULL, 'OPENAI_COMPATIBLE', 'https://api.deepinfra.com/v1/openai', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://deepinfra.com/login', 'https://deepinfra.com/dash/api_keys', 'https://deepinfra.com/pricing', 'https://deepinfra.com/docs', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'DEEPINFRA', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 14', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-fireworks', 'FIREWORKS', 'Fireworks AI', NULL, 'OPENAI_COMPATIBLE', 'https://api.fireworks.ai/inference/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://fireworks.ai/login', 'https://app.fireworks.ai/settings/users/api-keys', 'https://fireworks.ai/pricing', 'https://docs.fireworks.ai', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'FIREWORKS', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 15', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-together', 'TOGETHER', 'Together AI', NULL, 'OPENAI_COMPATIBLE', 'https://api.together.xyz/v1', '/models', 'BARE_ARRAY', '/models', 'API_KEY', true, false, 'https://api.together.ai/signup', 'https://api.together.ai/settings/api-keys', 'https://www.together.ai/pricing', 'https://docs.together.ai', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'TOGETHER', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 16', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-mistral', 'MISTRAL', 'Mistral AI', NULL, 'OPENAI_COMPATIBLE', 'https://api.mistral.ai/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://console.mistral.ai', 'https://console.mistral.ai/api-keys', 'https://mistral.ai/pricing', 'https://docs.mistral.ai', true, true, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'MISTRAL', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 17', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-moonshot', 'MOONSHOT', 'Moonshot AI (Kimi)', NULL, 'OPENAI_COMPATIBLE', 'https://api.moonshot.ai/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://platform.moonshot.ai', 'https://platform.moonshot.ai/console/api-keys', 'https://platform.moonshot.ai/docs/pricing/chat', 'https://platform.moonshot.ai/docs', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'MOONSHOT', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 18', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-zai', 'ZAI', 'Z.ai (Zhipu GLM)', NULL, 'OPENAI_COMPATIBLE', 'https://api.z.ai/api/paas/v4', NULL, 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://z.ai/model-api', 'https://z.ai/manage-apikey/apikey-list', 'https://docs.z.ai/guides/overview/pricing', 'https://docs.z.ai', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'ZAI', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 19', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-qwen', 'QWEN', 'Alibaba Cloud Model Studio (Qwen)', NULL, 'OPENAI_COMPATIBLE', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://www.alibabacloud.com/product/model-studio', 'https://modelstudio.console.alibabacloud.com', 'https://www.alibabacloud.com/help/en/model-studio/models', 'https://www.alibabacloud.com/help/en/model-studio', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'QWEN', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 20', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-cloudflare', 'CLOUDFLARE', 'Cloudflare Workers AI', NULL, 'OPENAI_COMPATIBLE', 'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1', 'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/models/search?task=Text%20Generation&per_page=100', 'CLOUDFLARE_SEARCH', 'https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/models/search?per_page=1', 'API_KEY', false, false, 'https://dash.cloudflare.com/sign-up', 'https://dash.cloudflare.com/profile/api-tokens', 'https://developers.cloudflare.com/workers-ai/platform/pricing/', 'https://developers.cloudflare.com/workers-ai/', true, true, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'CLOUDFLARE', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 21', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-vercel-ai-gateway', 'VERCEL_AI_GATEWAY', 'Vercel AI Gateway', NULL, 'OPENAI_COMPATIBLE', 'https://ai-gateway.vercel.sh/v1', '/models', 'OPENAI_LIST', '/models', 'API_KEY', true, false, 'https://vercel.com/signup', 'https://vercel.com/dashboard', 'https://vercel.com/docs/ai-gateway/pricing', 'https://vercel.com/docs/ai-gateway', true, true, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'VERCEL_AI_GATEWAY', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 22', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-perplexity', 'PERPLEXITY', 'Perplexity Sonar', NULL, 'OPENAI_COMPATIBLE', 'https://api.perplexity.ai', NULL, 'OPENAI_LIST', NULL, 'API_KEY', false, false, 'https://www.perplexity.ai', 'https://www.perplexity.ai/account/api', 'https://docs.perplexity.ai/getting-started/pricing', 'https://docs.perplexity.ai', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'PERPLEXITY', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
          { description: 'row 23', sql: `INSERT INTO connector_provider_definitions (id, key, display_name, description, adapter_family, default_base_url, models_endpoint, models_response_format, health_check_endpoint, auth_type, supports_native_tools, supports_vision, register_url, api_key_url, pricing_url, docs_url, default_is_pay_as_you_go, has_free_tier, is_active, is_built_in, ever_connected, capability_defaults, created_by, updated_by, created_at, updated_at, connector_provider, auth_header_name, auth_header_scheme, chat_completions_path) VALUES ('builtin-provider-cohere', 'COHERE', 'Cohere', NULL, 'OPENAI_COMPATIBLE', 'https://api.cohere.ai/compatibility/v1', 'https://api.cohere.com/v1/models?endpoint=chat&page_size=1000', 'COHERE_MODELS', 'https://api.cohere.com/v1/models?endpoint=chat&page_size=1', 'API_KEY', true, false, 'https://dashboard.cohere.com/welcome/register', 'https://dashboard.cohere.com/api-keys', 'https://cohere.com/pricing', 'https://docs.cohere.com', true, false, true, true, false, '{}', NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'COHERE', 'Authorization', 'Bearer', '/chat/completions') ON CONFLICT DO NOTHING` },
        ],
        postcheck: [{ description: 'all rows there', sql: 'SELECT count(*) >= 23 FROM "connector_provider_definitions"' }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
