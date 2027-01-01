#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/07a2147a82ca68e83c0c64fcbe51b976e33700a4db37c1b8ec0f571501517116/contract';
import endContract from '../../snapshots/07a2147a82ca68e83c0c64fcbe51b976e33700a4db37c1b8ec0f571501517116/contract.json' with { type: 'json' };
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
        typeName: 'HighlightAspect',
        members: ['PORTRAIT', 'LANDSCAPE', 'BOTH'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightAssetKind',
        members: ['SOURCE', 'AUDIO', 'FRAMES', 'CLIP_VIDEO', 'THUMBNAIL', 'CAPTIONS'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightCandidateStatus',
        members: ['PROPOSED', 'SELECTED', 'REJECTED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightCategory',
        members: [
          'VIRAL_POTENTIAL',
          'BEST_SCENE',
          'HILARIOUS',
          'FUNNY',
          'COOL',
          'EMOTIONAL',
          'INFORMATIVE',
          'SURPRISING',
          'BEST_KILL',
          'BEST_PLAY',
          'CLUTCH',
          'SWEATY',
          'THUG_LIFE',
          'FAIL',
          'RAGE_REACTION',
          'SCORING_PLAY',
          'SKILL',
          'DRAMA',
          'CELEBRATION',
          'KEY_DEVELOPMENT',
          'DIRECT_QUOTE',
          'EVIDENCE_SHOWN',
          'CONFRONTATION',
          'CONTEXT_EXPLAINED',
          'REVEAL',
          'LIVE_DEMO',
          'VERDICT',
          'PRACTICAL_TIP',
          'COMPARISON',
          'HOT_TAKE',
          'STORY',
          'DEBATE_CLASH',
          'QUOTABLE',
          'EXPERT_INSIGHT',
          'PEAK_PERFORMANCE',
          'CROWD_MOMENT',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightChargeKind',
        members: ['ANALYSIS', 'MODEL', 'RENDER', 'CORRECTION'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightClipEditStatus',
        members: ['QUEUED', 'RENDERING', 'READY', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightClipStatus',
        members: ['PENDING', 'RENDERING', 'READY', 'FAILED', 'EXPIRED', 'DELETED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightJobStatus',
        members: [
          'QUEUED',
          'RUNNING',
          'PAUSED_CREDITS',
          'CANCELLING',
          'CANCELLED',
          'COMPLETED',
          'COMPLETED_PARTIAL',
          'FAILED',
          'DELETING',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightPauseReason',
        members: ['CREDITS', 'APPROVED_CAP', 'TOKENS'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightPublicationStatus',
        members: [
          'QUEUED',
          'WAITING_QUOTA',
          'UPLOADING',
          'PROCESSING',
          'PUBLISHED',
          'FAILED',
          'OUTCOME_UNKNOWN',
          'CANCELLED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightRenditionAspect',
        members: ['PORTRAIT', 'LANDSCAPE', 'SQUARE'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightRenditionStatus',
        members: ['PENDING', 'RENDERING', 'READY', 'FAILED', 'CANCELLED', 'EXPIRED', 'DELETED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightRightsStage',
        members: ['CREATE', 'PUBLISH'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightSourceKind',
        members: ['LINK', 'UPLOAD'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightSpendKind',
        members: ['FIXED', 'MODEL'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightStage',
        members: [
          'PREFLIGHT',
          'ACQUIRE',
          'SCAN',
          'TRANSCRIBE',
          'RESEARCH',
          'OBSERVE',
          'CANDIDATES',
          'JUDGE',
          'COPY',
          'RENDER',
          'FINALIZE',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightStageStatus',
        members: ['PENDING', 'RUNNING', 'SUCCEEDED', 'SKIPPED', 'DEGRADED', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightTokenHoldState',
        members: ['PENDING', 'OPEN', 'SETTLING', 'SETTLED', 'RELEASED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightTranscriptSource',
        members: ['CAPTION_MANUAL', 'CAPTION_AUTO', 'STT'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightTranscriptTiming',
        members: ['WORD', 'SENTENCE', 'CHUNK'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightUploadStatus',
        members: [
          'UPLOADING',
          'VALIDATING',
          'READY',
          'REJECTED',
          'CANCELLED',
          'EXPIRED',
          'CONSUMED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightVisibility',
        members: ['PRIVATE', 'UNLISTED', 'PUBLIC'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightWorkUnitStatus',
        members: ['PENDING', 'RUNNING', 'DONE', 'FAILED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'HighlightYoutubeAccountStatus',
        members: ['ACTIVE', 'REAUTH_REQUIRED', 'REVOKED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveCapability',
        members: [
          'PLAYER_ONLY',
          'AUDIO',
          'AUDIO_VISION',
          'LINK_ONLY',
          'BROWSER_CAPTURE',
          'SERVER_PULL',
          'RECORDED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveChargeKind',
        members: ['FREE', 'PAID', 'GRACE', 'VISION', 'ENHANCEMENT', 'CORRECTION'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveFeedEventKind',
        members: ['SUMMARY', 'HIGHLIGHT', 'VISUAL', 'GAP', 'FINAL', 'REPORT', 'CONTEXT'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveHighlightType',
        members: [
          'DECISION',
          'ANNOUNCEMENT',
          'DEMONSTRATION',
          'KEY_STATEMENT',
          'QUESTION',
          'MILESTONE',
          'OTHER',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveMode',
        members: ['AUDIO', 'AUDIO_VISION', 'SMART_AUTO'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveOwedOutcome',
        members: ['COLLECTED', 'WAIVED', 'NOTHING_DUE', 'FORGIVEN'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LivePipelineStage',
        members: ['STT', 'SUMMARY', 'TRANSLATION', 'VISION', 'ENHANCEMENT'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LivePlatform',
        members: [
          'YOUTUBE',
          'TWITCH',
          'KICK',
          'FACEBOOK',
          'TIKTOK',
          'INSTAGRAM',
          'RUMBLE',
          'BIGO',
          'LINKEDIN',
          'DISCORD',
          'TELEGRAM',
          'BILIBILI',
          'CHZZK',
          'SOOP',
          'NIMO',
          'DAILYMOTION',
          'X',
          'VIMEO',
          'TROVO',
          'DLIVE',
          'HUYA',
          'DOUYU',
          'DOUYIN',
          'TWITCASTING',
          'NICONICO',
          'PICARTO',
          'ODYSEE',
          'RUTUBE',
          'VK',
          'OK',
          'REDDIT',
          'STREAMABLE',
          'NAVER_TV',
          'KAKAO_TV',
          'WEIBO',
          'SHOWROOM',
          'LIVE17',
          'MIXCLOUD',
          'BLUESKY',
          'VK_PLAY_LIVE',
          'PEERTUBE',
          'STEAM',
          'GOODGAME',
          'YOUNOW',
          'RAIPLAY',
          'RAIPLAY_SOUND',
          'BFMTV',
          'CBS_NEWS',
          'LRT',
          'FRANCE_TV',
          'ROYA',
          'MATCH_TV',
          'RTVC_PLAY',
          'TUNEIN',
          'WEBCAMERA_PL',
          'TED',
          'SOUNDCLOUD',
          'BANDCAMP',
          'ARCHIVE_ORG',
          'NINEGAG',
          'PINTEREST',
          'BITCHUTE',
          'GOOGLE_DRIVE',
          'DROPBOX',
          'LOOM',
          'SPREAKER',
          'APPLE_PODCASTS',
          'MEDAL',
          'UN_WEB_TV',
          'ZHIHU',
          'CNN',
          'VIDLII',
          'FLICKR',
          'ACFUN',
          'IMGUR',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveRunStatus',
        members: [
          'PENDING',
          'ACTIVE',
          'DELAYED',
          'STOPPING',
          'STOPPED',
          'ENDED',
          'FAILED',
          'DELETED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveSessionState',
        members: [
          'CONNECTING',
          'ACTIVE',
          'PAUSED',
          'CREDITS_REQUIRED',
          'GRACE',
          'EXHAUSTED',
          'UNSUPPORTED',
          'DETACHED',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveSourceKind',
        members: ['YOUTUBE', 'HLS', 'FIXTURE', 'PLATFORM'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'LiveTranslationTarget',
        members: ['SEGMENT', 'EVENT'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'highlight_tiktok_post_status',
        members: [
          'QUEUED',
          'POSTING',
          'PROCESSING',
          'PUBLISHED',
          'FAILED',
          'CANCELLED',
          'OUTCOME_UNKNOWN',
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_assets',
        columns: [
          col('bytes', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('deleted_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', '"HighlightAssetKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightAssetKind' } },
          }),
          col('producer_stage', '"HighlightStage"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStage' } },
          }),
          col('relative_path', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sha256', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_candidates',
        columns: [
          col('candidate_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('category', '"HighlightCategory"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightCategory' } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('details', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('end_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('evidence', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('final_score', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('local_score', 'float8', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/float8@1' },
          }),
          col('rank', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('start_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', '"HighlightCandidateStatus"', {
            notNull: true,
            default: lit('PROPOSED'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightCandidateStatus' },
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
        table: 'highlight_clip_edits',
        columns: [
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('aspect', '"HighlightRenditionAspect"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightRenditionAspect' },
            },
          }),
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('captions', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('clip_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('end_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('framing', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('render_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('start_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', '"HighlightClipEditStatus"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightClipEditStatus' } },
          }),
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
        table: 'highlight_clips',
        columns: [
          col('candidate_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('captions', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('category', '"HighlightCategory"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightCategory' } },
          }),
          col('copy_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('edited_by_user', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('end_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('explanation', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('rank', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('start_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', '"HighlightClipStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightClipStatus' } },
          }),
          col('tags', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', {
            notNull: true,
            default: lit(''),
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
        table: 'highlight_job_continues',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_job_models',
        columns: [
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('supports_vision', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_job_refunds',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('completed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('holds', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('job_created_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('refunded_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['job_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_jobs',
        columns: [
          col('approved_max_micro_usd', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('aspect', '"HighlightAspect"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightAspect' } },
          }),
          col('auto_upload', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('auto_upload_note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('cancel_requested_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('categories', '"HighlightCategory"[]', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightCategory' },
              many: true,
            },
          }),
          col('charged_micro_usd', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('clip_count', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('clip_max_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('clip_min_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('clips_expire_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('context_brief', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('current_stage', '"HighlightStage"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStage' } },
          }),
          col('delete_requested_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('duration_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('estimate_high_micro_usd', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('estimate_low_micro_usd', 'int8', {
            notNull: true,
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('failure_reasons', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('finished_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('finished_event_pending_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('lease_owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('output_language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pause_reason', '"HighlightPauseReason"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightPauseReason' } },
          }),
          col('plan_slug', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('platform', '"LivePlatform"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LivePlatform' } },
          }),
          col('policy_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('progress_percent', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('publish_defaults', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('queued_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('request_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reserved_disk_bytes', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('results_wiped_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('resume_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('source_channel_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('source_identity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_kind', '"HighlightSourceKind"', {
            notNull: true,
            default: lit('LINK'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightSourceKind' } },
          }),
          col('source_upload_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('stale_claims', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"HighlightJobStatus"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightJobStatus' } },
          }),
          col('style_instructions', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('visibility', '"HighlightVisibility"', {
            notNull: true,
            default: lit('PRIVATE'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightVisibility' } },
          }),
          col('watch_url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('youtube_account_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_model_calls',
        columns: [
          col('charged_micro_usd', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('cost_disclosed', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('pending_settlement', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reply', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('request_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('stage', '"HighlightStage"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStage' } },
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
        table: 'highlight_oauth_states',
        columns: [
          col('consent_version', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expires_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pkce_verifier_cipher', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('state_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('used_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_observations',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('end_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('events', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('start_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('summary', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('unit_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_pick_replacements',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason_code', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('replaced_model', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('replaced_provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sequence', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('supports_vision', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_policy_versions',
        columns: [
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('config', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_provider_costs',
        columns: [
          col('absorbed_user_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('cost_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('estimated', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('free_job', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('job_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('latency_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('platform_credit_covered_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('platform_record_claimed_until', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('platform_record_due', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('platform_record_skip', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('platform_recorded_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('stage', '"HighlightStage"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStage' } },
          }),
          col('succeeded', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('units', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('unusable_reply', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_publications',
        columns: [
          col('account_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('bytes_sent', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('clip_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('finished_event_pending_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('lease_owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('made_for_kids', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('notify_subscribers', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('paid_promotion', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('publish_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('published_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('rendition_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('schedule_gap_minutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('schedule_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"HighlightPublicationStatus"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightPublicationStatus' },
            },
          }),
          col('synthetic_media', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('tags', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('total_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('upload_session_cipher', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('video_checked_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('video_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('video_id_removed_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('visibility', '"HighlightVisibility"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightVisibility' } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_renditions',
        columns: [
          col('aspect', '"HighlightRenditionAspect"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightRenditionAspect' },
            },
          }),
          col('captions_asset_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('clip_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('duration_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('height', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('render_version', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('size_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('spec', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('status', '"HighlightRenditionStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightRenditionStatus' },
            },
          }),
          col('thumbnail_asset_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('video_asset_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('width', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_research_notes',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('host', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('query', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('snippet', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_rights_attestations',
        columns: [
          col('attested_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ip_hash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('locale', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('source_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('stage', '"HighlightRightsStage"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightRightsStage' } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_scanner_health',
        columns: [
          col('checked_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reachable', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('signature_built_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('signature_version', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_signal_buckets',
        columns: [
          col('bucket_index', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('data', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_source_fetch_config',
        columns: [
          col('api_token_cipher', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', {
            notNull: true,
            default: lit('singleton'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('max_attempts_per_job', 'int4', {
            notNull: true,
            default: lit(2),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('max_calls_per_day', 'int4', {
            notNull: true,
            default: lit(300),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('quality', 'int4', {
            notNull: true,
            default: lit(720),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('request_timeout_seconds', 'int4', {
            notNull: true,
            default: lit(120),
            codecRef: { codecId: 'pg/int4@1' },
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
        table: 'highlight_source_fetch_days',
        columns: [
          col('day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('facts_calls', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('link_calls', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['day'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_spend_reservations',
        columns: [
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('counted_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('generation', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', '"HighlightSpendKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightSpendKind' } },
          }),
          col('payg_reservation_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reservation_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reserved_micro_usd', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('settled_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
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
        table: 'highlight_stage_runs',
        columns: [
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('finished_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('stage', '"HighlightStage"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStage' } },
          }),
          col('started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"HighlightStageStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStageStatus' } },
          }),
          col('units_done', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('units_total', 'int4', {
            notNull: true,
            default: lit(0),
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
        table: 'highlight_tiktok_accounts',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('nickname', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('open_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('refresh_lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('refresh_token_cipher', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('status', '"HighlightYoutubeAccountStatus"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightYoutubeAccountStatus' },
            },
          }),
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
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_tiktok_app_config',
        columns: [
          col('audited', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('client_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('client_secret_cipher', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', {
            notNull: true,
            default: lit('singleton'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('redirect_uri', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'highlight_tiktok_posts',
        columns: [
          col('account_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('allow_comment', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('allow_duet', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('allow_stitch', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('aspect', '"HighlightRenditionAspect"', {
            notNull: true,
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightRenditionAspect' },
            },
          }),
          col('asset_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('branded_content', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('clip_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('consent_version', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('consented_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('duration_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('fail_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('held_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('held_bytes', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('hold_until', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('init_started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('lease_owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('open_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('post_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('privacy_level', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publish_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('publish_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('published_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('pull_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('released_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('rendition_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('request_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', '"highlight_tiktok_post_status"', {
            notNull: true,
            default: lit('QUEUED'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'highlight_tiktok_post_status' },
            },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('your_brand', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_tiktok_sends',
        columns: [
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('open_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sent_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_token_holds',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('estimated_tokens', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('generation', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('held_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('hold_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('output_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('request_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('state', '"HighlightTokenHoldState"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightTokenHoldState' } },
          }),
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
        table: 'highlight_tombstones',
        columns: [
          col('deleted_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('job_created_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['job_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_transcript_segments',
        columns: [
          col('end_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_lyric', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('pauses', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('seq', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('source', '"HighlightTranscriptSource"', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightTranscriptSource' },
            },
          }),
          col('start_ms', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('timing', '"HighlightTranscriptTiming"', {
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightTranscriptTiming' },
            },
          }),
          col('word_stops', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('words', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_uploads',
        columns: [
          col('check_attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('check_generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('check_lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('check_lease_owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('check_max_bytes', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('check_max_height', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('check_max_seconds', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('check_queued_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('check_retry_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('chunk_bytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('duration_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('extension', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('height', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('received', 'bytea', { notNull: true, codecRef: { codecId: 'pg/bytea@1' } }),
          col('scanned_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('sha256', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('size_bytes', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('status', '"HighlightUploadStatus"', {
            notNull: true,
            default: lit('UPLOADING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightUploadStatus' } },
          }),
          col('total_chunks', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('width', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_usage_charges',
        columns: [
          col('corrects_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', '"HighlightChargeKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightChargeKind' } },
          }),
          col('micro_usd', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('policy_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('reservation_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('units', 'int4', {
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
        table: 'highlight_votes',
        columns: [
          col('candidate_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('category', '"HighlightCategory"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightCategory' } },
          }),
          col('comment', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('details', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_position', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('score', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_work_units',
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
          col('error_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('input', 'jsonb', {
            notNull: true,
            default: lit({}),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('job_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('phase', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('result', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('stage', '"HighlightStage"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightStage' } },
          }),
          col('status', '"HighlightWorkUnitStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'HighlightWorkUnitStatus' } },
          }),
          col('unit_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_youtube_accounts',
        columns: [
          col('channel_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('channel_title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('consent_version', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('consented_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_verified_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('refresh_lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('refresh_token_cipher', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('scopes', 'text[]', { codecRef: { codecId: 'pg/text@1', many: true } }),
          col('status', '"HighlightYoutubeAccountStatus"', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: {
              codecId: 'pg/enum@1',
              typeParams: { typeName: 'HighlightYoutubeAccountStatus' },
            },
          }),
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
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_youtube_app_config',
        columns: [
          col('client_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('client_secret_cipher', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('enabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', {
            notNull: true,
            default: lit('singleton'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('redirect_uri', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'highlight_youtube_quota_days',
        columns: [
          col('day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('insert_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['day'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'highlight_youtube_user_quota_days',
        columns: [
          col('day', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('insert_count', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['user_id', 'day'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_billing_states',
        columns: [
          col('grace_consumed', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('grace_started_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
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
        table: 'live_enhancements',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('cost_micro_usd', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('event_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('event_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('request_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('session_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_feed_event_versions',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('event_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_feed_events',
        columns: [
          col('body', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('confidence', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('end_at', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('event_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('evidence', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('highlight_type', '"LiveHighlightType"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveHighlightType' } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('importance', 'int4', {
            notNull: true,
            default: lit(1),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('is_open', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('kind', '"LiveFeedEventKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveFeedEventKind' } },
          }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('start_at', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('topic_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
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
        table: 'live_memory_snapshots',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('key_facts', 'jsonb', {
            notNull: true,
            default: lit([]),
            codecRef: { codecId: 'pg/jsonb@1' },
          }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('summary', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('up_to_at', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_owed_charges',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('cap_left_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('charge_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('completion_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('next_attempt_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('outcome', '"LiveOwedOutcome"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveOwedOutcome' } },
          }),
          col('paid_approved', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('prompt_tokens', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('provider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('released_seen_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('reservation_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('session_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('settled_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('surface', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('usage_month', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('workflow', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['charge_key'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_policy_versions',
        columns: [
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('config', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_processing_runs',
        columns: [
          col('active_key', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('capture_session_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('checkpoint_at', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('ended_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('failure_code', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('generation', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_commit_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('last_work_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('lease_expires_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('lease_owner', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('mode', '"LiveMode"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveMode' } },
          }),
          col('next_segment_seq', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('pipeline_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('processed_media_seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('processing_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"LiveRunStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveRunStatus' } },
          }),
          col('stream_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('working_since', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_provider_costs',
        columns: [
          col('cost_micro_usd', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('estimated', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('latency_ms', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('stage', '"LivePipelineStage"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LivePipelineStage' } },
          }),
          col('succeeded', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('units', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_run_tombstones',
        columns: [
          col('deleted_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['run_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_session_coverage',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('ends_in_gap', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('from_at', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('session_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('to_at', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_streams',
        columns: [
          col('access_scope', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('capability', '"LiveCapability"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveCapability' } },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('declared_host', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('platform', '"LivePlatform"', {
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LivePlatform' } },
          }),
          col('source_identity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_kind', '"LiveSourceKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveSourceKind' } },
          }),
          col('source_url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_transcript_segments',
        columns: [
          col('confidence', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('end_at', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('processed_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('provider', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('seq', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('start_at', 'int8', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('uncertain', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_translations',
        columns: [
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('model', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('target_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('target_kind', '"LiveTranslationTarget"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveTranslationTarget' } },
          }),
          col('text', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('title', 'text', { codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_usage_charges',
        columns: [
          col('corrects_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idempotency_key', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('kind', '"LiveChargeKind"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveChargeKind' } },
          }),
          col('micro_usd', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('policy_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('reservation_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('run_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('session_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('user_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'live_usage_months',
        columns: [
          col('free_seconds_used', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('month', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('paid_seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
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
        table: 'live_viewer_sessions',
        columns: [
          col('accrued_media_seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('billed_seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('created_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('detached_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('language', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_heartbeat_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('last_playback_at', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('mode', '"LiveMode"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveMode' } },
          }),
          col('next_block_index', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('paid_approved_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('pending_seconds', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('policy_version', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('rights_attested_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('run_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('spending_cap_micro_usd', 'int8', { codecRef: { codecId: 'pg/int8@1' } }),
          col('spent_micro_usd', 'int8', {
            notNull: true,
            default: lit('0'),
            codecRef: { codecId: 'pg/int8@1' },
          }),
          col('started_at', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('state', '"LiveSessionState"', {
            notNull: true,
            default: lit('CONNECTING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'LiveSessionState' } },
          }),
          col('stream_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('summary', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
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
        table: 'highlight_assets',
        index: 'highlight_assets_expires_at_deleted_at_idx',
        columns: ['expires_at', 'deleted_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_assets',
        index: 'highlight_assets_job_id_kind_idx',
        columns: ['job_id', 'kind'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_assets',
        index: 'highlight_assets_relative_path_key',
        columns: ['relative_path'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_candidates',
        index: 'highlight_candidates_job_id_candidate_key_key',
        columns: ['job_id', 'candidate_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_candidates',
        index: 'highlight_candidates_job_id_status_rank_idx',
        columns: ['job_id', 'status', 'rank'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_clip_edits',
        index: 'highlight_clip_edits_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_clip_edits',
        index: 'highlight_clip_edits_clip_id_created_at_idx',
        columns: ['clip_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_clip_edits',
        index: 'highlight_clip_edits_status_created_at_idx',
        columns: ['status', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_clip_edits',
        index: 'highlight_clip_edits_user_id_status_idx',
        columns: ['user_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_clips',
        index: 'highlight_clips_candidate_id_key',
        columns: ['candidate_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_clips',
        index: 'highlight_clips_job_id_rank_key',
        columns: ['job_id', 'rank'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_job_continues',
        index: 'highlight_job_continues_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_job_continues',
        index: 'highlight_job_continues_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_job_models',
        index: 'highlight_job_models_job_id_position_key',
        columns: ['job_id', 'position'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_job_models',
        index: 'highlight_job_models_job_id_provider_model_key',
        columns: ['job_id', 'provider', 'model'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_job_refunds',
        index: 'highlight_job_refunds_completed_at_next_attempt_at_idx',
        columns: ['completed_at', 'next_attempt_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_created_at_id_idx',
        columns: [
          { name: 'created_at', direction: 'desc' },
          { name: 'id', direction: 'desc' },
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_finished_event_pending_at_idx',
        columns: ['finished_event_pending_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_results_wiped_at_clips_expire_at_idx',
        columns: ['results_wiped_at', 'clips_expire_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_source_upload_id_key',
        columns: ['source_upload_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_status_resume_at_lease_expires_at_idx',
        columns: ['status', 'resume_at', 'lease_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_user_id_created_at_id_idx',
        columns: ['user_id', 'created_at', 'id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_jobs',
        index: 'highlight_jobs_user_id_idempotency_key_key',
        columns: ['user_id', 'idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_model_calls',
        index: 'highlight_model_calls_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_model_calls',
        index: 'highlight_model_calls_request_id_key',
        columns: ['request_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_oauth_states',
        index: 'highlight_oauth_states_expires_at_idx',
        columns: ['expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_oauth_states',
        index: 'highlight_oauth_states_state_hash_key',
        columns: ['state_hash'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_observations',
        index: 'highlight_observations_job_id_start_ms_idx',
        columns: ['job_id', 'start_ms'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_observations',
        index: 'highlight_observations_job_id_unit_key_model_key_key',
        columns: ['job_id', 'unit_key', 'model_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_pick_replacements',
        index: 'highlight_pick_replacements_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_pick_replacements',
        index: 'highlight_pick_replacements_job_id_position_sequence_key',
        columns: ['job_id', 'position', 'sequence'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_pick_replacements',
        index: 'highlight_pick_replacements_job_id_provider_model_key',
        columns: ['job_id', 'provider', 'model'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_policy_versions',
        index: 'highlight_policy_versions_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_policy_versions',
        index: 'highlight_policy_versions_version_key',
        columns: ['version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_provider_costs',
        index: 'highlight_provider_costs_absorbed_user_id_created_at_idx',
        columns: ['absorbed_user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_provider_costs',
        index: 'highlight_provider_costs_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_provider_costs',
        index: 'highlight_provider_costs_free_job_created_at_idx',
        columns: ['free_job', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_provider_costs',
        index: 'highlight_provider_costs_idempotency_key_key',
        columns: ['idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_provider_costs',
        index: 'highlight_provider_costs_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_provider_costs',
        index: 'highlight_provider_costs_platform_record_due_created_at_idx',
        columns: ['platform_record_due', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_account_id_publish_at_idx',
        columns: ['account_id', 'publish_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_account_id_status_idx',
        columns: ['account_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_finished_event_pending_at_idx',
        columns: ['finished_event_pending_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_rendition_id_idx',
        columns: ['rendition_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_status_next_attempt_at_lease_expires_idx',
        columns: ['status', 'next_attempt_at', 'lease_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_publications',
        index: 'highlight_publications_user_id_idempotency_key_rendition_id_key',
        columns: ['user_id', 'idempotency_key', 'rendition_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_renditions',
        index: 'highlight_renditions_clip_id_aspect_render_version_key',
        columns: ['clip_id', 'aspect', 'render_version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_research_notes',
        index: 'highlight_research_notes_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_rights_attestations',
        index: 'highlight_rights_attestations_user_id_job_id_idx',
        columns: ['user_id', 'job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_signal_buckets',
        index: 'highlight_signal_buckets_job_id_bucket_index_key',
        columns: ['job_id', 'bucket_index'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_spend_reservations',
        index: 'highlight_spend_reservations_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_spend_reservations',
        index: 'highlight_spend_reservations_job_id_settled_at_idx',
        columns: ['job_id', 'settled_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_spend_reservations',
        index: 'highlight_spend_reservations_settled_at_created_at_idx',
        columns: ['settled_at', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_stage_runs',
        index: 'highlight_stage_runs_job_id_stage_key',
        columns: ['job_id', 'stage'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_accounts',
        index: 'highlight_tiktok_accounts_open_id_key',
        columns: ['open_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_accounts',
        index: 'highlight_tiktok_accounts_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_account_id_idx',
        columns: ['account_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_clip_id_idx',
        columns: ['clip_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_open_id_status_idx',
        columns: ['open_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_released_at_status_idx',
        columns: ['released_at', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_status_publish_at_idx',
        columns: ['status', 'publish_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        index: 'highlight_tiktok_posts_user_id_idempotency_key_rendition_id_key',
        columns: ['user_id', 'idempotency_key', 'rendition_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_sends',
        index: 'highlight_tiktok_sends_open_key_sent_at_idx',
        columns: ['open_key', 'sent_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tiktok_sends',
        index: 'highlight_tiktok_sends_sent_at_idx',
        columns: ['sent_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_token_holds',
        index: 'highlight_token_holds_hold_key_key',
        columns: ['hold_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_token_holds',
        index: 'highlight_token_holds_job_id_state_idx',
        columns: ['job_id', 'state'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_token_holds',
        index: 'highlight_token_holds_state_created_at_idx',
        columns: ['state', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_tombstones',
        index: 'highlight_tombstones_user_id_job_created_at_idx',
        columns: ['user_id', 'job_created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_transcript_segments',
        index: 'highlight_transcript_segments_job_id_seq_key',
        columns: ['job_id', 'seq'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_transcript_segments',
        index: 'highlight_transcript_segments_job_id_start_ms_idx',
        columns: ['job_id', 'start_ms'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_uploads',
        index: 'highlight_uploads_status_updated_at_idx',
        columns: ['status', 'updated_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_uploads',
        index: 'highlight_uploads_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_usage_charges',
        index: 'highlight_usage_charges_idempotency_key_key',
        columns: ['idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_usage_charges',
        index: 'highlight_usage_charges_job_id_idx',
        columns: ['job_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_usage_charges',
        index: 'highlight_usage_charges_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_votes',
        index: 'highlight_votes_candidate_id_model_position_key',
        columns: ['candidate_id', 'model_position'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_work_units',
        index: 'highlight_work_units_job_id_stage_phase_status_idx',
        columns: ['job_id', 'stage', 'phase', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_work_units',
        index: 'highlight_work_units_job_id_stage_unit_key_key',
        columns: ['job_id', 'stage', 'unit_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_youtube_accounts',
        index: 'highlight_youtube_accounts_channel_id_idx',
        columns: ['channel_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_youtube_accounts',
        index: 'highlight_youtube_accounts_user_id_channel_id_key',
        columns: ['user_id', 'channel_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'highlight_youtube_user_quota_days',
        index: 'highlight_youtube_user_quota_days_day_idx',
        columns: ['day'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_enhancements',
        index: 'live_enhancements_request_id_key',
        columns: ['request_id'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_enhancements',
        index: 'live_enhancements_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_feed_event_versions',
        index: 'live_feed_event_versions_event_id_version_key',
        columns: ['event_id', 'version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_feed_events',
        index: 'live_feed_events_run_id_event_key_key',
        columns: ['run_id', 'event_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_feed_events',
        index: 'live_feed_events_run_id_start_at_idx',
        columns: ['run_id', 'start_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_memory_snapshots',
        index: 'live_memory_snapshots_run_id_up_to_at_idx',
        columns: ['run_id', 'up_to_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_owed_charges',
        index: 'live_owed_charges_settled_at_next_attempt_at_idx',
        columns: ['settled_at', 'next_attempt_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_owed_charges',
        index: 'live_owed_charges_user_id_idx',
        columns: ['user_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_policy_versions',
        index: 'live_policy_versions_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_policy_versions',
        index: 'live_policy_versions_version_key',
        columns: ['version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_processing_runs',
        index: 'live_processing_runs_active_key_key',
        columns: ['active_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_processing_runs',
        index: 'live_processing_runs_status_lease_expires_at_idx',
        columns: ['status', 'lease_expires_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_processing_runs',
        index: 'live_processing_runs_stream_id_created_at_idx',
        columns: ['stream_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_provider_costs',
        index: 'live_provider_costs_created_at_stage_idx',
        columns: ['created_at', 'stage'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_provider_costs',
        index: 'live_provider_costs_idempotency_key_key',
        columns: ['idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_session_coverage',
        index: 'live_session_coverage_run_id_idx',
        columns: ['run_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_session_coverage',
        index: 'live_session_coverage_session_id_from_at_idx',
        columns: ['session_id', 'from_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_streams',
        index: 'live_streams_source_identity_access_scope_key',
        columns: ['source_identity', 'access_scope'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_transcript_segments',
        index: 'live_transcript_segments_run_id_seq_key',
        columns: ['run_id', 'seq'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_transcript_segments',
        index: 'live_transcript_segments_run_id_start_at_idx',
        columns: ['run_id', 'start_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_translations',
        index: 'live_translations_run_id_idx',
        columns: ['run_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_translations',
        index: 'live_translations_target_kind_target_id_language_source_ver_key',
        columns: ['target_kind', 'target_id', 'language', 'source_version'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_usage_charges',
        index: 'live_usage_charges_created_at_idx',
        columns: ['created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_usage_charges',
        index: 'live_usage_charges_idempotency_key_key',
        columns: ['idempotency_key'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_usage_charges',
        index: 'live_usage_charges_user_id_created_at_idx',
        columns: ['user_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_usage_months',
        index: 'live_usage_months_user_id_month_key',
        columns: ['user_id', 'month'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_viewer_sessions',
        index: 'live_viewer_sessions_run_id_state_idx',
        columns: ['run_id', 'state'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'live_viewer_sessions',
        index: 'live_viewer_sessions_user_id_created_at_id_idx',
        columns: ['user_id', 'created_at', 'id'],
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
        table: 'highlight_assets',
        foreignKey: {
          name: 'highlight_assets_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_candidates',
        foreignKey: {
          name: 'highlight_candidates_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_clip_edits',
        foreignKey: {
          name: 'highlight_clip_edits_clip_id_fkey',
          columns: ['clip_id'],
          references: { schema: 'public', table: 'highlight_clips', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_clips',
        foreignKey: {
          name: 'highlight_clips_candidate_id_fkey',
          columns: ['candidate_id'],
          references: { schema: 'public', table: 'highlight_candidates', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_clips',
        foreignKey: {
          name: 'highlight_clips_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_job_models',
        foreignKey: {
          name: 'highlight_job_models_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_model_calls',
        foreignKey: {
          name: 'highlight_model_calls_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_observations',
        foreignKey: {
          name: 'highlight_observations_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_pick_replacements',
        foreignKey: {
          name: 'highlight_pick_replacements_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_publications',
        foreignKey: {
          name: 'highlight_publications_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'highlight_youtube_accounts', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_publications',
        foreignKey: {
          name: 'highlight_publications_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_publications',
        foreignKey: {
          name: 'highlight_publications_rendition_id_fkey',
          columns: ['rendition_id'],
          references: { schema: 'public', table: 'highlight_renditions', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_renditions',
        foreignKey: {
          name: 'highlight_renditions_clip_id_fkey',
          columns: ['clip_id'],
          references: { schema: 'public', table: 'highlight_clips', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_research_notes',
        foreignKey: {
          name: 'highlight_research_notes_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_signal_buckets',
        foreignKey: {
          name: 'highlight_signal_buckets_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_spend_reservations',
        foreignKey: {
          name: 'highlight_spend_reservations_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_stage_runs',
        foreignKey: {
          name: 'highlight_stage_runs_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        foreignKey: {
          name: 'highlight_tiktok_posts_account_id_fkey',
          columns: ['account_id'],
          references: { schema: 'public', table: 'highlight_tiktok_accounts', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        foreignKey: {
          name: 'highlight_tiktok_posts_clip_id_fkey',
          columns: ['clip_id'],
          references: { schema: 'public', table: 'highlight_clips', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_tiktok_posts',
        foreignKey: {
          name: 'highlight_tiktok_posts_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_transcript_segments',
        foreignKey: {
          name: 'highlight_transcript_segments_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_votes',
        foreignKey: {
          name: 'highlight_votes_candidate_id_fkey',
          columns: ['candidate_id'],
          references: { schema: 'public', table: 'highlight_candidates', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'highlight_work_units',
        foreignKey: {
          name: 'highlight_work_units_job_id_fkey',
          columns: ['job_id'],
          references: { schema: 'public', table: 'highlight_jobs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_enhancements',
        foreignKey: {
          name: 'live_enhancements_event_id_fkey',
          columns: ['event_id'],
          references: { schema: 'public', table: 'live_feed_events', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_enhancements',
        foreignKey: {
          name: 'live_enhancements_session_id_fkey',
          columns: ['session_id'],
          references: { schema: 'public', table: 'live_viewer_sessions', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_feed_event_versions',
        foreignKey: {
          name: 'live_feed_event_versions_event_id_fkey',
          columns: ['event_id'],
          references: { schema: 'public', table: 'live_feed_events', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_feed_events',
        foreignKey: {
          name: 'live_feed_events_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'live_processing_runs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_memory_snapshots',
        foreignKey: {
          name: 'live_memory_snapshots_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'live_processing_runs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_processing_runs',
        foreignKey: {
          name: 'live_processing_runs_stream_id_fkey',
          columns: ['stream_id'],
          references: { schema: 'public', table: 'live_streams', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_provider_costs',
        foreignKey: {
          name: 'live_provider_costs_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'live_processing_runs', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_session_coverage',
        foreignKey: {
          name: 'live_session_coverage_session_id_fkey',
          columns: ['session_id'],
          references: { schema: 'public', table: 'live_viewer_sessions', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_transcript_segments',
        foreignKey: {
          name: 'live_transcript_segments_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'live_processing_runs', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_viewer_sessions',
        foreignKey: {
          name: 'live_viewer_sessions_run_id_fkey',
          columns: ['run_id'],
          references: { schema: 'public', table: 'live_processing_runs', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'live_viewer_sessions',
        foreignKey: {
          name: 'live_viewer_sessions_stream_id_fkey',
          columns: ['stream_id'],
          references: { schema: 'public', table: 'live_streams', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // What a contract cannot state, exactly as the Prisma 7 migrations left it.
      rawSql({
        id: 'function highlight_enroll_job_refund()',
        label: 'Create function highlight_enroll_job_refund()',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'highlight_enroll_job_refund')`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `CREATE OR REPLACE FUNCTION public.highlight_enroll_job_refund()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO '$user', 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM highlight_renditions r
    JOIN highlight_clips c ON c.id = r.clip_id
    WHERE c.job_id = NEW.id AND r.video_asset_id IS NOT NULL
  ) THEN
    INSERT INTO highlight_job_refunds (job_id, user_id, job_created_at, holds)
    VALUES (
      NEW.id,
      NEW.user_id,
      NEW.created_at,
      COALESCE(
        (
          SELECT jsonb_agg(DISTINCT jsonb_build_object('kind', s.kind, 'reservationKey', s.reservation_key))
          FROM highlight_spend_reservations s
          WHERE s.job_id = NEW.id
        ),
        '[]'::jsonb
      )
    )
    ON CONFLICT (job_id) DO NOTHING;
  END IF;
  RETURN NULL;
END
$function$
`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'highlight_enroll_job_refund')`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_job_models_position_check',
        label: 'Add constraint "highlight_job_models_position_check" to "highlight_job_models"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_job_models_position_check' AND conrelid = 'public.highlight_job_models'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_job_models ADD CONSTRAINT "highlight_job_models_position_check" CHECK ((("position" >= 0) AND ("position" <= 4)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_job_models_position_check' AND conrelid = 'public.highlight_job_models'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_votes_score_check',
        label: 'Add constraint "highlight_votes_score_check" to "highlight_votes"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_votes_score_check' AND conrelid = 'public.highlight_votes'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_votes ADD CONSTRAINT "highlight_votes_score_check" CHECK (((score >= 0) AND (score <= 100)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_votes_score_check' AND conrelid = 'public.highlight_votes'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_jobs_progress_check',
        label: 'Add constraint "highlight_jobs_progress_check" to "highlight_jobs"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_jobs_progress_check' AND conrelid = 'public.highlight_jobs'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_jobs ADD CONSTRAINT "highlight_jobs_progress_check" CHECK (((progress_percent >= 0) AND (progress_percent <= 100)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_jobs_progress_check' AND conrelid = 'public.highlight_jobs'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_work_units_phase_check',
        label: 'Add constraint "highlight_work_units_phase_check" to "highlight_work_units"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_work_units_phase_check' AND conrelid = 'public.highlight_work_units'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_work_units ADD CONSTRAINT "highlight_work_units_phase_check" CHECK ((phase >= 0))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_work_units_phase_check' AND conrelid = 'public.highlight_work_units'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_youtube_quota_days_day_check',
        label:
          'Add constraint "highlight_youtube_quota_days_day_check" to "highlight_youtube_quota_days"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_youtube_quota_days_day_check' AND conrelid = 'public.highlight_youtube_quota_days'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_youtube_quota_days ADD CONSTRAINT "highlight_youtube_quota_days_day_check" CHECK ((day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_youtube_quota_days_day_check' AND conrelid = 'public.highlight_youtube_quota_days'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_youtube_user_quota_days_day_check',
        label:
          'Add constraint "highlight_youtube_user_quota_days_day_check" to "highlight_youtube_user_quota_days"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_youtube_user_quota_days_day_check' AND conrelid = 'public.highlight_youtube_user_quota_days'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_youtube_user_quota_days ADD CONSTRAINT "highlight_youtube_user_quota_days_day_check" CHECK ((day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_youtube_user_quota_days_day_check' AND conrelid = 'public.highlight_youtube_user_quota_days'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_model_calls_charged_check',
        label: 'Add constraint "highlight_model_calls_charged_check" to "highlight_model_calls"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_model_calls_charged_check' AND conrelid = 'public.highlight_model_calls'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_model_calls ADD CONSTRAINT "highlight_model_calls_charged_check" CHECK ((charged_micro_usd >= 0))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_model_calls_charged_check' AND conrelid = 'public.highlight_model_calls'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_spend_reservations_amounts_check',
        label:
          'Add constraint "highlight_spend_reservations_amounts_check" to "highlight_spend_reservations"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_spend_reservations_amounts_check' AND conrelid = 'public.highlight_spend_reservations'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_spend_reservations ADD CONSTRAINT "highlight_spend_reservations_amounts_check" CHECK (((reserved_micro_usd >= 0) AND ((counted_micro_usd IS NULL) OR (counted_micro_usd >= 0)) AND (generation >= 0)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_spend_reservations_amounts_check' AND conrelid = 'public.highlight_spend_reservations'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_spend_reservations_state_check',
        label:
          'Add constraint "highlight_spend_reservations_state_check" to "highlight_spend_reservations"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_spend_reservations_state_check' AND conrelid = 'public.highlight_spend_reservations'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_spend_reservations ADD CONSTRAINT "highlight_spend_reservations_state_check" CHECK ((((settled_at IS NULL) AND (active_key IS NOT NULL) AND (counted_micro_usd IS NULL)) OR ((settled_at IS NOT NULL) AND (active_key IS NULL) AND (counted_micro_usd IS NOT NULL))))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_spend_reservations_state_check' AND conrelid = 'public.highlight_spend_reservations'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_uploads_size_check',
        label: 'Add constraint "highlight_uploads_size_check" to "highlight_uploads"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_uploads_size_check' AND conrelid = 'public.highlight_uploads'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_uploads ADD CONSTRAINT "highlight_uploads_size_check" CHECK (((size_bytes > 0) AND (chunk_bytes > 0) AND (total_chunks > 0)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_uploads_size_check' AND conrelid = 'public.highlight_uploads'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_pick_replacements_sequence_check',
        label:
          'Add constraint "highlight_pick_replacements_sequence_check" to "highlight_pick_replacements"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_pick_replacements_sequence_check' AND conrelid = 'public.highlight_pick_replacements'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_pick_replacements ADD CONSTRAINT "highlight_pick_replacements_sequence_check" CHECK (((sequence >= 1) AND (sequence <= 2)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_pick_replacements_sequence_check' AND conrelid = 'public.highlight_pick_replacements'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_token_holds_amounts_check',
        label: 'Add constraint "highlight_token_holds_amounts_check" to "highlight_token_holds"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_token_holds_amounts_check' AND conrelid = 'public.highlight_token_holds'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_token_holds ADD CONSTRAINT "highlight_token_holds_amounts_check" CHECK (((estimated_tokens >= 0) AND ((held_tokens IS NULL) OR (held_tokens >= 0)) AND ((input_tokens IS NULL) OR (input_tokens >= 0)) AND ((output_tokens IS NULL) OR (output_tokens >= 0)) AND (generation >= 0)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_token_holds_amounts_check' AND conrelid = 'public.highlight_token_holds'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_token_holds_settled_check',
        label: 'Add constraint "highlight_token_holds_settled_check" to "highlight_token_holds"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_token_holds_settled_check' AND conrelid = 'public.highlight_token_holds'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_token_holds ADD CONSTRAINT "highlight_token_holds_settled_check" CHECK (((state <> 'SETTLED'::"HighlightTokenHoldState") OR ((input_tokens IS NOT NULL) AND (output_tokens IS NOT NULL))))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_token_holds_settled_check' AND conrelid = 'public.highlight_token_holds'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_scanner_health_one_row',
        label: 'Add constraint "highlight_scanner_health_one_row" to "highlight_scanner_health"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_scanner_health_one_row' AND conrelid = 'public.highlight_scanner_health'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_scanner_health ADD CONSTRAINT "highlight_scanner_health_one_row" CHECK ((id = 'highlight-clamav'::text))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_scanner_health_one_row' AND conrelid = 'public.highlight_scanner_health'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_source_fetch_config_quality_check',
        label:
          'Add constraint "highlight_source_fetch_config_quality_check" to "highlight_source_fetch_config"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_quality_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_source_fetch_config ADD CONSTRAINT "highlight_source_fetch_config_quality_check" CHECK ((quality = ANY (ARRAY[360, 480, 720, 1080])))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_quality_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_source_fetch_config_attempts_check',
        label:
          'Add constraint "highlight_source_fetch_config_attempts_check" to "highlight_source_fetch_config"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_attempts_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_source_fetch_config ADD CONSTRAINT "highlight_source_fetch_config_attempts_check" CHECK (((max_attempts_per_job >= 1) AND (max_attempts_per_job <= 5)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_attempts_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_source_fetch_config_calls_check',
        label:
          'Add constraint "highlight_source_fetch_config_calls_check" to "highlight_source_fetch_config"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_calls_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_source_fetch_config ADD CONSTRAINT "highlight_source_fetch_config_calls_check" CHECK (((max_calls_per_day >= 0) AND (max_calls_per_day <= 100000)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_calls_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_source_fetch_config_timeout_check',
        label:
          'Add constraint "highlight_source_fetch_config_timeout_check" to "highlight_source_fetch_config"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_timeout_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_source_fetch_config ADD CONSTRAINT "highlight_source_fetch_config_timeout_check" CHECK (((request_timeout_seconds >= 30) AND (request_timeout_seconds <= 300)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_config_timeout_check' AND conrelid = 'public.highlight_source_fetch_config'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_source_fetch_days_day_check',
        label:
          'Add constraint "highlight_source_fetch_days_day_check" to "highlight_source_fetch_days"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_days_day_check' AND conrelid = 'public.highlight_source_fetch_days'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_source_fetch_days ADD CONSTRAINT "highlight_source_fetch_days_day_check" CHECK ((day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'::text))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_days_day_check' AND conrelid = 'public.highlight_source_fetch_days'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'highlight_source_fetch_days_calls_check',
        label:
          'Add constraint "highlight_source_fetch_days_calls_check" to "highlight_source_fetch_days"',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_days_calls_check' AND conrelid = 'public.highlight_source_fetch_days'::regclass)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `ALTER TABLE highlight_source_fetch_days ADD CONSTRAINT "highlight_source_fetch_days_calls_check" CHECK (((facts_calls >= 0) AND (link_calls >= 0)))`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'highlight_source_fetch_days_calls_check' AND conrelid = 'public.highlight_source_fetch_days'::regclass)`,
          },
        ],
      }),
      rawSql({
        id: 'trigger highlight_job_refund_enroll',
        label: 'Create trigger highlight_job_refund_enroll',
        operationClass: 'additive',
        target: { id: 'postgres' },
        precheck: [
          {
            description: 'not there yet',
            sql: `SELECT NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'highlight_job_refund_enroll' AND NOT tgisinternal)`,
          },
        ],
        execute: [
          {
            description: 'create it',
            sql: `CREATE TRIGGER highlight_job_refund_enroll AFTER UPDATE OF status ON public.highlight_jobs FOR EACH ROW WHEN (((new.status = 'FAILED'::"HighlightJobStatus") AND (old.status IS DISTINCT FROM new.status))) EXECUTE FUNCTION highlight_enroll_job_refund()`,
          },
        ],
        postcheck: [
          {
            description: 'now there',
            sql: `SELECT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'highlight_job_refund_enroll' AND NOT tgisinternal)`,
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
