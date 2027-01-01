#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5c053b8551afe36521a9aa76bd587676e3e194165cb2d1f026faf484004c6a19/contract';
import endContract from '../../snapshots/5c053b8551afe36521a9aa76bd587676e3e194165cb2d1f026faf484004c6a19/contract.json' with { type: 'json' };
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
        typeName: 'CandidateStatus',
        members: ['PENDING', 'APPROVED', 'REJECTED', 'IMPORTED', 'DUPLICATE', 'STALE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'DiscoveryRunStatus',
        members: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'DiscoverySourceType',
        members: ['OLLAMA_REGISTRY', 'OLLAMA_LIBRARY', 'MANUAL'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'DownloadStatus',
        members: ['AVAILABLE', 'UNAVAILABLE', 'CLOUD_ONLY', 'UNKNOWN'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LocalModelRole',
        members: [
          'ROUTER',
          'LOCAL_FALLBACK_CHAT',
          'LOCAL_REASONING',
          'LOCAL_CODING',
          'LOCAL_FILE_GENERATION',
          'LOCAL_THINKING',
          'LOCAL_IMAGE_GENERATION',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelCategory',
        members: [
          'CODING',
          'FILE_GENERATION',
          'IMAGE_GENERATION',
          'ROUTING',
          'REASONING',
          'THINKING',
          'GENERAL',
          'MEDICAL',
          'MARKETING',
          'BUSINESS',
          'LITERATURE',
          'AGENT',
          'SUMMARIZATION',
          'JUDGE',
          'TRANSLATION',
          'VISION',
          'EMBEDDING',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PullJobPhase',
        members: ['QUEUED', 'DOWNLOADING', 'INSTALLING', 'FINALIZING', 'DONE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PullJobStatus',
        members: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'INSTALLING'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'RuntimeType',
        members: ['OLLAMA', 'VLLM', 'LLAMA_CPP', 'LOCAL_AI', 'COMFYUI'],
      }),
      this.createTable({
        schema: 'public',
        table: 'discovery_candidates',
        columns: [
          col('business_categories', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('capabilities', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('confidence', 'float8', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('display_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('download_status', '"DownloadStatus"', {
            notNull: true,
            default: lit('UNKNOWN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DownloadStatus' } },
          }),
          col('duplicate_of_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('family_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('hardware_profiles', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('imported_entry_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ollama_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parameter_count', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('rejection_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('runtime', '"RuntimeType"', {
            notNull: true,
            default: lit('OLLAMA'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RuntimeType' } },
          }),
          col('size_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('source_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"CandidateStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'CandidateStatus' } },
          }),
          col('suggested_category', '"ModelCategory"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelCategory' } },
          }),
          col('tag', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'discovery_runs',
        columns: [
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('discovered_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('failed_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('imported_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('is_dry_run', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('skipped_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('source_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"DiscoveryRunStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DiscoveryRunStatus' } },
          }),
          col('triggered_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'discovery_sources',
        columns: [
          col('base_url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('categories', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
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
          col('last_run_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('max_results', 'int4', {
            notNull: true,
            default: lit(50),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('min_quality', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"DiscoverySourceType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DiscoverySourceType' } },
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
        table: 'local_model_roles',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('model_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('role', '"LocalModelRole"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LocalModelRole' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'local_models',
        columns: [
          col('category', '"ModelCategory"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelCategory' } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('family', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_installed', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parameters', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('quantization', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('runtime', '"RuntimeType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RuntimeType' } },
          }),
          col('size_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('tag', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'model_catalog_entries',
        columns: [
          col('business_categories', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('capabilities', 'text[]', { codecRef: { codecId: 'pg/text@1', many: true } }),
          col('category', '"ModelCategory"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelCategory' } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('discovery_source_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('display_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('download_status', '"DownloadStatus"', {
            notNull: true,
            default: lit('UNKNOWN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DownloadStatus' } },
          }),
          col('hardware_profiles', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_discovered', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('is_recommended', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('last_verified_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ollama_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('parameter_count', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('quantization', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('runtime', '"RuntimeType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RuntimeType' } },
          }),
          col('search_browser_reasons', 'text[]', {
            default: lit([]),
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('search_browser_score', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('search_browser_score_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('size_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('source_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tag', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'pull_jobs',
        columns: [
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('downloaded_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('error_message', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('install_attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('install_step', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('last_progress_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('model_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('phase', '"PullJobPhase"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PullJobPhase' } },
          }),
          col('progress', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('resumed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('retry_attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('runtime', '"RuntimeType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RuntimeType' } },
          }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"PullJobStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PullJobStatus' } },
          }),
          col('total_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'runtime_configs',
        columns: [
          col('base_url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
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
          col('runtime', '"RuntimeType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RuntimeType' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_candidates',
        index: 'discovery_candidates_download_status_idx',
        columns: ['download_status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_candidates',
        index: 'discovery_candidates_ollama_name_idx',
        columns: ['ollama_name'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_candidates',
        index: 'discovery_candidates_run_id_name_tag_key',
        columns: ['run_id', 'name', 'tag'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_candidates',
        index: 'discovery_candidates_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_candidates',
        index: 'discovery_candidates_suggested_category_idx',
        columns: ['suggested_category'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_runs',
        index: 'discovery_runs_source_id_idx',
        columns: ['source_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_runs',
        index: 'discovery_runs_started_at_idx',
        columns: ['started_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_runs',
        index: 'discovery_runs_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_sources',
        index: 'discovery_sources_is_enabled_idx',
        columns: ['is_enabled'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_sources',
        index: 'discovery_sources_name_key',
        columns: ['name'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'discovery_sources',
        index: 'discovery_sources_type_idx',
        columns: ['type'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_model_roles',
        index: 'local_model_roles_model_id_idx',
        columns: ['model_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_model_roles',
        index: 'local_model_roles_role_idx',
        columns: ['role'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_model_roles',
        index: 'local_model_roles_role_is_active_key',
        columns: ['role', 'is_active'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_models',
        index: 'local_models_category_idx',
        columns: ['category'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_models',
        index: 'local_models_is_installed_idx',
        columns: ['is_installed'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_models',
        index: 'local_models_name_tag_runtime_key',
        columns: ['name', 'tag', 'runtime'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'local_models',
        index: 'local_models_runtime_idx',
        columns: ['runtime'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_catalog_entries',
        index: 'model_catalog_entries_category_idx',
        columns: ['category'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_catalog_entries',
        index: 'model_catalog_entries_download_status_idx',
        columns: ['download_status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_catalog_entries',
        index: 'model_catalog_entries_is_discovered_idx',
        columns: ['is_discovered'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_catalog_entries',
        index: 'model_catalog_entries_name_tag_runtime_key',
        columns: ['name', 'tag', 'runtime'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_catalog_entries',
        index: 'model_catalog_entries_runtime_idx',
        columns: ['runtime'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'model_catalog_entries',
        index: 'model_catalog_entries_search_browser_score_idx',
        columns: ['search_browser_score'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'pull_jobs',
        index: 'pull_jobs_runtime_idx',
        columns: ['runtime'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'pull_jobs',
        index: 'pull_jobs_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'runtime_configs',
        index: 'runtime_configs_runtime_key',
        columns: ['runtime'],
        extras: { unique: true },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'discovery_candidates',
        foreignKey: {
          name: 'discovery_candidates_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'discovery_runs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'discovery_runs',
        foreignKey: {
          name: 'discovery_runs_source_id_fkey',
          columns: ['source_id'],
          references: { schema: 'public', table: 'discovery_sources', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'local_model_roles',
        foreignKey: {
          name: 'local_model_roles_model_id_fkey',
          columns: ['model_id'],
          references: { schema: 'public', table: 'local_models', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'model_catalog_entries',
        foreignKey: {
          name: 'model_catalog_entries_discovery_source_id_fkey',
          columns: ['discovery_source_id'],
          references: { schema: 'public', table: 'discovery_sources', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
