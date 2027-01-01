#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5472a33c781eb65fae666ef15054065c33c435bf515c3491448f6b77fda3924a/contract';
import endContract from '../../snapshots/5472a33c781eb65fae666ef15054065c33c435bf515c3491448f6b77fda3924a/contract.json' with { type: 'json' };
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
      this.createExtension({ schema: 'public', extension: 'pg_trgm' }),
      this.createExtension({ schema: 'public', extension: 'unaccent' }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationChangeRequestStatus',
        members: ['PENDING', 'ACCEPTED', 'REJECTED', 'APPLIED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationCommentStatus',
        members: ['VISIBLE', 'HIDDEN', 'DELETED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationGenerationState',
        members: ['GENERATING', 'FAILED', 'CANCELLED', 'DONE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationReactionValue',
        members: ['LIKE', 'DISLIKE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationReportReason',
        members: ['SPAM', 'ABUSE', 'PRIVATE_INFORMATION', 'UNSAFE_CONTENT', 'OTHER'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationReportStatus',
        members: ['OPEN', 'RESOLVED', 'DISMISSED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationSafetyStatus',
        members: ['APPROVED', 'REVIEW_REQUIRED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PublicationStatus',
        members: ['DRAFT', 'READY_FOR_REVIEW', 'PUBLISHED', 'UNPUBLISHED', 'REVOKED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'RevisionReviewStatus',
        members: ['PENDING', 'READY_FOR_REVIEW', 'OWNER_APPROVED', 'STALE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'TranslationStatus',
        members: ['PENDING', 'RUNNING', 'READY', 'FAILED'],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_board_words',
        columns: [
          col('freq', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('lang', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('word', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['lang', 'word'])],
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
        table: 'thread_format_passes',
        columns: [
          col('code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('owner_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('result_markdown', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('revision_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_change_requests',
        columns: [
          col('accepted_revision_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('owner_response', 'character varying(2000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 2000 } },
          }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('requester_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"PublicationChangeRequestStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'PublicationChangeRequestStatus' },
            },
          }),
          col('suggestion', 'character varying(5000)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 5000 } },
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
        table: 'thread_publication_comment_mentions',
        columns: [
          col('comment_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('username', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['comment_id', 'user_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_comment_reactions',
        columns: [
          col('comment_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('value', '"PublicationReactionValue"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'PublicationReactionValue' },
            },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_comments',
        columns: [
          col('author_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'character varying(5000)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 5000 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('parent_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reply_to_user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('root_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"PublicationCommentStatus"', {
            notNull: true,
            default: lit('VISIBLE'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'PublicationCommentStatus' },
            },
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
        table: 'thread_publication_reactions',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('value', '"PublicationReactionValue"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'PublicationReactionValue' },
            },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_readers',
        columns: [
          col('first_seen_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reader_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['publication_id', 'reader_hash'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_reports',
        columns: [
          col('comment_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('details', 'character varying(1000)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 1000 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('moderated_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('moderated_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', '"PublicationReportReason"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PublicationReportReason' } },
          }),
          col('reporter_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"PublicationReportStatus"', {
            notNull: true,
            default: lit('OPEN'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PublicationReportStatus' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_revisions',
        columns: [
          col('content', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('content_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('critic_score', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('edit_idempotency_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('edit_request_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('index_eligible', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('judge_score', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('owner_approved_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('revalidation_job_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('review_status', '"RevisionReviewStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'RevisionReviewStatus' } },
          }),
          col('revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('safety_reasons', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('safety_status', '"PublicationSafetyStatus"', {
            notNull: true,
            default: lit('REVIEW_REQUIRED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PublicationSafetyStatus' } },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('validated_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_search_docs',
        columns: [
          col('body_norm', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('comment_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('content_locale', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('dislike_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('doc_version', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('excerpt', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('like_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publication_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('published_at', 'timestamptz(6)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('reading_minutes', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title_norm', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('trending_score', 'float8', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('tsv', 'tsvector', {
            codecRef: { codecId: 'sql/raw@1', typeParams: { sql: 'tsvector' } },
          }),
          col('updated_at', 'timestamptz(6)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 6 } },
          }),
          col('view_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['publication_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publication_translations',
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
          col('failure_code', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('locale', 'character varying(8)', {
            notNull: true,
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 8 } },
          }),
          col('markdown', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'character varying(120)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 120 } },
          }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_revision', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"TranslationStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'TranslationStatus' } },
          }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('translated_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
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
        table: 'thread_publication_views',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publication_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('viewer_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'thread_publications',
        columns: [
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
          col('generation_failure_code', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('generation_failure_retryable', 'bool', { codecRef: { codecId: 'pg/bool@1' } }),
          col('generation_failure_step', 'character varying(64)', {
            codecRef: { codecId: 'sql/varchar@1', typeParams: { length: 64 } },
          }),
          col('generation_job_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('generation_state', '"PublicationGenerationState"', {
            default: lit('GENERATING'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'PublicationGenerationState' },
            },
          }),
          col('generation_state_checked_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('owner_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('publication_type', 'text', {
            notNull: true,
            default: lit('article'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('published_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reader_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('safety_consents', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_snapshot', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('start_key_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('start_request_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"PublicationStatus"', {
            notNull: true,
            default: lit('DRAFT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PublicationStatus' } },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('view_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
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
        table: 'thread_deleted_accounts',
        index: 'thread_deleted_accounts_event_id_key',
        columns: ['event_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_format_passes',
        index: 'thread_format_passes_owner_id_idempotency_key_key',
        columns: ['owner_id', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_format_passes',
        index: 'thread_format_passes_publication_id_created_at_idx',
        columns: ['publication_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_change_requests',
        index: 'thread_publication_change_requests_publication_id_requester_id_',
        columns: ['publication_id', 'requester_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_change_requests',
        index: 'thread_publication_change_requests_publication_id_status_create',
        columns: ['publication_id', 'status', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_change_requests',
        index: 'thread_publication_change_requests_requester_id_created_at_idx',
        columns: ['requester_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comment_mentions',
        index: 'thread_publication_comment_mentions_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comment_reactions',
        index: 'thread_publication_comment_reactions_comment_id_user_id_key',
        columns: ['comment_id', 'user_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comment_reactions',
        index: 'thread_publication_comment_reactions_comment_id_value_idx',
        columns: ['comment_id', 'value'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comment_reactions',
        index: 'thread_publication_comment_reactions_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comments',
        index: 'thread_publication_comments_author_id_created_at_idx',
        columns: ['author_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comments',
        index: 'thread_publication_comments_parent_id_idx',
        columns: ['parent_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comments',
        index: 'thread_publication_comments_publication_id_root_id_created_at_i',
        columns: ['publication_id', 'root_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comments',
        index: 'thread_publication_comments_publication_id_status_created_at_id',
        columns: ['publication_id', 'status', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_comments',
        index: 'thread_publication_comments_root_id_status_created_at_id_idx',
        columns: ['root_id', 'status', 'created_at', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_reactions',
        index: 'thread_publication_reactions_publication_id_user_id_key',
        columns: ['publication_id', 'user_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_reactions',
        index: 'thread_publication_reactions_publication_id_value_idx',
        columns: ['publication_id', 'value'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_readers',
        index: 'thread_publication_readers_reader_hash_idx',
        columns: ['reader_hash'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_reports',
        index: 'thread_publication_reports_publication_id_created_at_idx',
        columns: ['publication_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_reports',
        index: 'thread_publication_reports_status_created_at_idx',
        columns: ['status', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_revisions',
        index: 'thread_publication_revisions_edit_idempotency_key_key',
        columns: ['edit_idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_revisions',
        index: 'thread_publication_revisions_publication_id_review_status_idx',
        columns: ['publication_id', 'review_status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_revisions',
        index: 'thread_publication_revisions_publication_id_revision_key',
        columns: ['publication_id', 'revision'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_search_docs',
        index: 'board_docs_discussed_idx',
        columns: [
          { name: 'comment_count', direction: 'desc' },
          { name: 'published_at', direction: 'desc' },
          { name: 'slug', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_search_docs',
        index: 'board_docs_liked_idx',
        columns: [
          { name: 'like_count', direction: 'desc' },
          { name: 'published_at', direction: 'desc' },
          { name: 'slug', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_search_docs',
        index: 'board_docs_locale_published_idx',
        columns: [
          'content_locale',
          { name: 'published_at', direction: 'desc' },
          { name: 'slug', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_search_docs',
        index: 'board_docs_published_idx',
        columns: [
          { name: 'published_at', direction: 'desc' },
          { name: 'slug', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_search_docs',
        index: 'board_docs_trending_idx',
        columns: [
          { name: 'trending_score', direction: 'desc' },
          { name: 'published_at', direction: 'desc' },
          { name: 'slug', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_search_docs',
        index: 'board_docs_type_published_idx',
        columns: ['publication_type', { name: 'published_at', direction: 'desc' }],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_translations',
        index: 'thread_publication_translations_locale_status_idx',
        columns: ['locale', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_translations',
        index: 'thread_publication_translations_publication_id_locale_key',
        columns: ['publication_id', 'locale'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_translations',
        index: 'thread_publication_translations_status_updated_at_idx',
        columns: ['status', 'updated_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_views',
        index: 'thread_publication_views_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publication_views',
        index: 'thread_publication_views_publication_id_viewer_hash_created_at_',
        columns: ['publication_id', 'viewer_hash', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publications',
        index: 'thread_publications_generation_job_id_key',
        columns: ['generation_job_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publications',
        index: 'thread_publications_owner_id_created_at_idx',
        columns: ['owner_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publications',
        index: 'thread_publications_owner_id_start_key_hash_key',
        columns: ['owner_id', 'start_key_hash'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publications',
        index: 'thread_publications_slug_key',
        columns: ['slug'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'thread_publications',
        index: 'thread_publications_status_published_at_idx',
        columns: ['status', 'published_at'],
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
        table: 'thread_format_passes',
        foreignKey: {
          name: 'thread_format_passes_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_change_requests',
        foreignKey: {
          name: 'thread_publication_change_requests_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_comment_mentions',
        foreignKey: {
          name: 'thread_publication_comment_mentions_comment_id_fkey',
          columns: ['comment_id'],
          references: { schema: 'public', table: 'thread_publication_comments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_comment_reactions',
        foreignKey: {
          name: 'thread_publication_comment_reactions_comment_id_fkey',
          columns: ['comment_id'],
          references: { schema: 'public', table: 'thread_publication_comments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_comments',
        foreignKey: {
          name: 'thread_publication_comments_parent_id_fkey',
          columns: ['parent_id'],
          references: { schema: 'public', table: 'thread_publication_comments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_comments',
        foreignKey: {
          name: 'thread_publication_comments_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_comments',
        foreignKey: {
          name: 'thread_publication_comments_root_id_fkey',
          columns: ['root_id'],
          references: { schema: 'public', table: 'thread_publication_comments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_reactions',
        foreignKey: {
          name: 'thread_publication_reactions_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_readers',
        foreignKey: {
          name: 'thread_publication_readers_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_reports',
        foreignKey: {
          name: 'thread_publication_reports_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_reports',
        foreignKey: {
          name: 'thread_publication_reports_comment_id_fkey',
          columns: ['comment_id'],
          references: { schema: 'public', table: 'thread_publication_comments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_revisions',
        foreignKey: {
          name: 'thread_publication_revisions_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_search_docs',
        foreignKey: {
          name: 'thread_publication_search_docs_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_translations',
        foreignKey: {
          name: 'thread_publication_translations_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'thread_publication_views',
        foreignKey: {
          name: 'thread_publication_views_publication_id_fkey',
          columns: ['publication_id'],
          references: { schema: 'public', table: 'thread_publications', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // Indexes with an operator class, which a contract cannot state.
      rawSql({
        id: "thread_publication_search_docs_title_norm_trgm_idx",
        label: "Create index \"thread_publication_search_docs_title_norm_trgm_idx\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'thread_publication_search_docs_title_norm_trgm_idx')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX thread_publication_search_docs_title_norm_trgm_idx ON thread_publication_search_docs USING gin (title_norm gin_trgm_ops)` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'thread_publication_search_docs_title_norm_trgm_idx')` }],
      }),
      rawSql({
        id: "board_docs_title_prefix_idx",
        label: "Create index \"board_docs_title_prefix_idx\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'board_docs_title_prefix_idx')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX board_docs_title_prefix_idx ON thread_publication_search_docs USING btree (title_norm text_pattern_ops)` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'board_docs_title_prefix_idx')` }],
      }),
      rawSql({
        id: "thread_board_words_word_trgm_idx",
        label: "Create index \"thread_board_words_word_trgm_idx\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'thread_board_words_word_trgm_idx')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX thread_board_words_word_trgm_idx ON thread_board_words USING gin (word gin_trgm_ops)` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'thread_board_words_word_trgm_idx')` }],
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: "thread_publication_search_docs_tsv_idx",
        label: "Create index \"thread_publication_search_docs_tsv_idx\"",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [{ description: 'not there yet', sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'thread_publication_search_docs_tsv_idx')` }],
        execute: [{ description: 'create it', sql: `CREATE INDEX thread_publication_search_docs_tsv_idx ON thread_publication_search_docs USING gin (tsv)` }],
        postcheck: [{ description: 'now there', sql: `SELECT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'thread_publication_search_docs_tsv_idx')` }],
      }),
      // The table is rewritten by upserts and the stale scan: vacuum and analyse it early so bloat stays small.
      rawSql({
        id: "thread_publication_search_docs.autovacuum",
        label: "Vacuum \"thread_publication_search_docs\" early",
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [],
        execute: [{ description: 'set it', sql: `ALTER TABLE thread_publication_search_docs SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_analyze_scale_factor = 0.05)` }],
        postcheck: [{ description: 'now set', sql: `SELECT reloptions @> ARRAY['autovacuum_vacuum_scale_factor=0.05', 'autovacuum_analyze_scale_factor=0.05'] FROM pg_class WHERE oid = 'public.thread_publication_search_docs'::regclass` }],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
