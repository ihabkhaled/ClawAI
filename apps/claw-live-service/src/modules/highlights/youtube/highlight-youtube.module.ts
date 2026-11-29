import { Global, Module } from '@nestjs/common';

/**
 * WP9: OAuth, accounts, publications and quota. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_PUBLICATION_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 *
 * Runs for LIVE_ROLE api and all only (currentRoleRunsHighlightPublishing): it needs ENCRYPTION_KEY,
 * which the highlight-worker never holds. Quota: every insert increments the project day row and the
 * user's row (highlight_youtube_user_quota_days) in ONE transaction, both keyed by
 * highlightQuotaDay (Pacific date); deleting a job or a clip never lowers the user's count.
 */
@Global()
@Module({})
export class HighlightYoutubeModule {}
