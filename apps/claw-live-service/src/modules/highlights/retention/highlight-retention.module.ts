import { Global, Module } from '@nestjs/common';

/**
 * WP3: sweeper, user deletion, job deletion. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_DELETION_PORT and HIGHLIGHT_USER_PURGE_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 *
 * `user.deleted`: this module does NOT subscribe. Live's DeletionService is the one subscriber of
 * live-service (every subscriber of a pattern shares one RabbitMQ queue, so a second would receive
 * about half of the events) and calls `HighlightUserPurgePort.purgeUser` after its own deletion.
 *
 * Sweepers: the row and clip-volume sweeper runs for LIVE_ROLE api and all
 * (currentRoleRunsHighlightPublishing); the work-volume sweeper runs for highlight-worker and all
 * (currentRoleRunsHighlightEngine), because the work directory exists only on the worker.
 */
@Global()
@Module({})
export class HighlightRetentionModule {}
