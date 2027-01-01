#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/6390aea3c758203a3030b648253e7292a6e0410f6600378237c313d3bcc53ffe/contract';
import endContract from '../../snapshots/6390aea3c758203a3030b648253e7292a6e0410f6600378237c313d3bcc53ffe/contract.json' with { type: 'json' };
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
        typeName: 'DownloadStatus',
        members: ['AVAILABLE', 'PULLING', 'READY', 'ERROR'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LoadStatus',
        members: ['UNLOADED', 'LOADING', 'READY', 'CRASHED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'ModelCategory',
        members: ['CODING', 'REASONING', 'THINKING', 'GENERAL', 'FILE_GENERATION'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PullJobPhase',
        members: ['QUEUED', 'DOWNLOADING', 'INSTALLING', 'FINALIZING', 'DONE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PullJobStatus',
        members: ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'INSTALLING'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'QualityTier',
        members: ['SURVIVAL', 'BALANCED', 'BEST'],
      }),
      this.createTable({
        schema: 'public',
        table: 'BinaryRelease',
        columns: [
          col('archiveSha256', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('archiveUrl', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('binaryPath', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('installedAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('isActive', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('platform', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'FrontierCatalogEntry',
        columns: [
          col('activeParamsB', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('available', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('capabilities', 'text[]', { codecRef: { codecId: 'pg/text@1', many: true } }),
          col('category', '"ModelCategory"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'ModelCategory' } },
          }),
          col('chatTemplate', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('contextLength', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('displayName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('downloadStatus', '"DownloadStatus"', {
            notNull: true,
            default: lit('AVAILABLE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DownloadStatus' } },
          }),
          col('filePattern', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('fileSizeBytes', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('huggingfaceRepo', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isRecommended', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('license', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('loadStatus', '"LoadStatus"', {
            notNull: true,
            default: lit('UNLOADED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LoadStatus' } },
          }),
          col('manifestSha256', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parameterCount', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('qualityTier', '"QualityTier"', {
            notNull: true,
            default: lit('BALANCED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'QualityTier' } },
          }),
          col('recommendedGpuVramGb', 'int4', {
            notNull: true,
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('recommendedRamGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('requiredDiskGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('requiredRamGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('sourceUrl', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tag', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('totalParamsB', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'HardwareSnapshot',
        columns: [
          col('capturedAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('cpuCores', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('freeDiskGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('freeRamGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('gpuBackend', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('gpus', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('platform', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('totalDiskGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('totalRamGb', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ModelLoadEvent',
        columns: [
          col('errorMessage', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('eventType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('modelId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('occurredAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('pid', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('port', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PreflightOverrideAudit',
        columns: [
          col('hardwareSnapshot', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('modelId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('modelName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('occurredAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reasons', 'text[]', { codecRef: { codecId: 'pg/text@1', many: true } }),
          col('userId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'PullJob',
        columns: [
          col('completedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('completedFiles', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('currentFile', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('downloadedBytes', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('errorMessage', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('initiatedByUser', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('installAttempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('installStep', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lastProgressAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('modelId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('phase', '"PullJobPhase"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PullJobPhase' } },
          }),
          col('reasonCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('resumedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('retryAttempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('startedAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"PullJobStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PullJobStatus' } },
          }),
          col('totalBytes', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('totalFiles', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'RuntimeConfig',
        columns: [
          col('cpuMoe', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('ctxSize', 'int4', {
            notNull: true,
            default: lit(32768),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('customArgs', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('modelId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('nGpuLayers', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('threads', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'BinaryRelease',
        index: 'BinaryRelease_version_platform_key',
        columns: ['version', 'platform'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'FrontierCatalogEntry',
        index: 'FrontierCatalogEntry_category_isRecommended_idx',
        columns: ['category', 'isRecommended'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'FrontierCatalogEntry',
        index: 'FrontierCatalogEntry_name_tag_key',
        columns: ['name', 'tag'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'HardwareSnapshot',
        index: 'HardwareSnapshot_capturedAt_idx',
        columns: ['capturedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ModelLoadEvent',
        index: 'ModelLoadEvent_modelId_occurredAt_idx',
        columns: ['modelId', 'occurredAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PreflightOverrideAudit',
        index: 'PreflightOverrideAudit_modelId_occurredAt_idx',
        columns: ['modelId', 'occurredAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PullJob',
        index: 'PullJob_modelId_idx',
        columns: ['modelId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PullJob',
        index: 'PullJob_status_startedAt_idx',
        columns: ['status', 'startedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RuntimeConfig',
        index: 'RuntimeConfig_modelId_key',
        columns: ['modelId'],
        extras: { unique: true },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ModelLoadEvent',
        foreignKey: {
          name: 'ModelLoadEvent_modelId_fkey',
          columns: ['modelId'],
          references: { schema: 'public', table: 'FrontierCatalogEntry', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PullJob',
        foreignKey: {
          name: 'PullJob_modelId_fkey',
          columns: ['modelId'],
          references: { schema: 'public', table: 'FrontierCatalogEntry', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RuntimeConfig',
        foreignKey: {
          name: 'RuntimeConfig_modelId_fkey',
          columns: ['modelId'],
          references: { schema: 'public', table: 'FrontierCatalogEntry', columns: ['id'] },
          onDelete: 'restrict',
          onUpdate: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
