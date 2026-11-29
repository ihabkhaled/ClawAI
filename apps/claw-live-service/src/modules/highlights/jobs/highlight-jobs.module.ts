import { Global, Module } from '@nestjs/common';

/**
 * WP3: create, list, cancel, resume, delete, rights; clips and edit routes. An empty stub until its work package lands.
 * It provides and exports HIGHLIGHT_JOB_VIEW_PORT, HIGHLIGHT_RIGHTS_PORT (contracts/constants/highlight-tokens.constants.ts); @Global, so
 * no other module imports it.
 *
 * It also OWNS the FINALIZE stage (nobody else may): a `HighlightStageHandler` for
 * HighlightStage.FINALIZE registered with HIGHLIGHT_STAGE_REGISTRY in `onModuleInit`. FINALIZE ranks
 * the clips, decides NO_CLIPS or COMPLETED_PARTIAL, sends the finished event and the notification
 * (counts only, HIGHLIGHTS_FAILED only for FAILED, dedupe key `hl:<jobId>:finished`) and enqueues the
 * auto-uploads through PublicationPort.enqueueForJob. `DELETE /clips/:id` stops that clip's
 * uploads through PublicationPort.cancelForClip.
 *
 * Every route here except `GET /highlights/config` checks the policy's featureEnabled, killSwitch and
 * plans[slug].enabled on the server, in addition to HIGHLIGHTS_USE (see HighlightConfigResponse).
 */
@Global()
@Module({})
export class HighlightJobsModule {}
