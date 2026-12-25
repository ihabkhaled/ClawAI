// Nest injection tokens of the Highlight Studio ports (contracts/ports). The sub-module named in
// each comment provides AND exports the token; it is @Global, so no consumer imports it.

/** engine: HighlightStageRegistryPort. */
export const HIGHLIGHT_STAGE_REGISTRY = Symbol('HIGHLIGHT_STAGE_REGISTRY');
/** engine: HighlightEngineHealthPort (read by GET /health; an optional dependency of Live's HealthService). */
export const HIGHLIGHT_ENGINE_HEALTH_PORT = Symbol('HIGHLIGHT_ENGINE_HEALTH_PORT');
/** engine: HighlightFencedWriterPort. */
export const HIGHLIGHT_FENCED_WRITER = Symbol('HIGHLIGHT_FENCED_WRITER');
/** realtime: EventPort. */
export const HIGHLIGHT_EVENT_PORT = Symbol('HIGHLIGHT_EVENT_PORT');
/** policy: HighlightPolicyPort. */
export const HIGHLIGHT_POLICY_PORT = Symbol('HIGHLIGHT_POLICY_PORT');
/** jobs: JobViewPort. */
export const HIGHLIGHT_JOB_VIEW_PORT = Symbol('HIGHLIGHT_JOB_VIEW_PORT');
/** jobs: RightsPort. */
export const HIGHLIGHT_RIGHTS_PORT = Symbol('HIGHLIGHT_RIGHTS_PORT');
/**
 * retention: HighlightUserPurgePort (an optional dependency of Live's DeletionService, which calls it
 * from the one user.deleted handler).
 */
export const HIGHLIGHT_USER_PURGE_PORT = Symbol('HIGHLIGHT_USER_PURGE_PORT');
/** retention: DeletionPort. */
export const HIGHLIGHT_DELETION_PORT = Symbol('HIGHLIGHT_DELETION_PORT');
/** billing: ChargePort. */
export const HIGHLIGHT_CHARGE_PORT = Symbol('HIGHLIGHT_CHARGE_PORT');
/** billing: HighlightSplitChargePort, a fixed charge in two steps, for the worker gateway. */
export const HIGHLIGHT_SPLIT_CHARGE_PORT = Symbol('HIGHLIGHT_SPLIT_CHARGE_PORT');
/** engine: HighlightLeaseBoardPort, the leases this process holds right now. */
export const HIGHLIGHT_LEASE_BOARD = Symbol('HIGHLIGHT_LEASE_BOARD');
/** billing: HighlightWalletChargePort, what jobs really took from a wallet. */
export const HIGHLIGHT_WALLET_CHARGE_PORT = Symbol('HIGHLIGHT_WALLET_CHARGE_PORT');
/** billing: EstimatePort. */
export const HIGHLIGHT_ESTIMATE_PORT = Symbol('HIGHLIGHT_ESTIMATE_PORT');
/** billing: HighlightModelSpendPort, the reservation keyed by a picked call's request id. */
export const HIGHLIGHT_MODEL_SPEND_PORT = Symbol('HIGHLIGHT_MODEL_SPEND_PORT');
/** billing: HighlightCallPricingPort, a model's rates and the most one call can cost. */
export const HIGHLIGHT_CALL_PRICING_PORT = Symbol('HIGHLIGHT_CALL_PRICING_PORT');
/** models: ModelGatewayPort. */
export const HIGHLIGHT_MODEL_GATEWAY_PORT = Symbol('HIGHLIGHT_MODEL_GATEWAY_PORT');
/** media: SourceProbePort. */
export const HIGHLIGHT_SOURCE_PROBE_PORT = Symbol('HIGHLIGHT_SOURCE_PROBE_PORT');
/** API role only (ADR-302): the paid service's facts for a YouTube link our own read was refused on. */
export const HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT = Symbol('HIGHLIGHT_SOURCE_FACTS_FALLBACK_PORT');
/**
 * ACQUIRE and PREFLIGHT (ADR-302): the paid fetch for a YouTube link our own read was refused on. The worker role
 * provides a gateway client, `all` an in-process adapter over the same gateway manager. Optional: no provider, no fallback.
 */
export const HIGHLIGHT_SOURCE_LINK_PORT = Symbol('HIGHLIGHT_SOURCE_LINK_PORT');
/** media: MediaWorkspacePort. */
export const HIGHLIGHT_MEDIA_WORKSPACE_PORT = Symbol('HIGHLIGHT_MEDIA_WORKSPACE_PORT');
/** media: MediaToolPort. */
export const HIGHLIGHT_MEDIA_TOOL_PORT = Symbol('HIGHLIGHT_MEDIA_TOOL_PORT');
/** research: ResearchPort. */
export const HIGHLIGHT_RESEARCH_PORT = Symbol('HIGHLIGHT_RESEARCH_PORT');
/** delivery: ClipStorePort. */
export const HIGHLIGHT_CLIP_STORE_PORT = Symbol('HIGHLIGHT_CLIP_STORE_PORT');
/** youtube: PublicationPort. */
export const HIGHLIGHT_PUBLICATION_PORT = Symbol('HIGHLIGHT_PUBLICATION_PORT');
/** upload: HighlightUploadPort, the video-file source (ADR-254). */
export const HIGHLIGHT_UPLOAD_PORT = Symbol('HIGHLIGHT_UPLOAD_PORT');
/** tokens: HighlightTokenMeterPort, the user's daily token allowance held per call (ADR-257). */
export const HIGHLIGHT_TOKEN_METER_PORT = Symbol('HIGHLIGHT_TOKEN_METER_PORT');
/** tokens: HighlightPickLeasePort, one billed pick at a time per user (ADR-257). */
export const HIGHLIGHT_PICK_LEASE_PORT = Symbol('HIGHLIGHT_PICK_LEASE_PORT');
/** upload-check: HighlightSourceScanPort, the sniff and ClamAV scan of a link download (G3, ADR-259). */
export const HIGHLIGHT_SOURCE_SCAN_PORT = Symbol('HIGHLIGHT_SOURCE_SCAN_PORT');
/** billing: HighlightPlatformChargePort, the platform steps of the quality wave charged at their real cost (ADR-303). */
export const HIGHLIGHT_PLATFORM_CHARGE_PORT = Symbol('HIGHLIGHT_PLATFORM_CHARGE_PORT');
/** tiktok: HighlightPullMediaPort, the held file TikTok downloads (optional dependency of delivery's media route). */
export const HIGHLIGHT_PULL_MEDIA_PORT = Symbol('HIGHLIGHT_PULL_MEDIA_PORT');
/** tiktok: HighlightTiktokPort (optional dependency of clip and job delete, job and user purge). */
export const HIGHLIGHT_TIKTOK_PORT = Symbol('HIGHLIGHT_TIKTOK_PORT');
export const HIGHLIGHT_START_GATE_PORT = Symbol('HIGHLIGHT_START_GATE_PORT');
