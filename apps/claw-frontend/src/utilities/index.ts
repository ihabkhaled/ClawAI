export { passesSeverityGate } from './client-log-severity.utility';
export { isAuthRefreshExemptPath } from './auth-refresh-exemption.utility';
export { getAccessToken, clearAuthStorage } from './api.utility';
export {
  clearBrowserSessionMarker,
  hasBrowserSessionMarker,
  markBrowserSession,
} from './auth-session-cookie.utility';
export {
  flagEmojiFromIso2,
  toE164,
  isE164,
  parseE164,
  detectCountryFromE164,
  findCountryByIso2,
} from './phone.utility';
export { cn } from './cn.utility';
export { extractTextFromReactNode } from './react-node-text.utility';
export { getConfidenceLabel, getConfidenceClass } from './confidence.utility';
export { formatBytes } from './format-bytes.utility';
export { getLevelBadgeClass, formatLogLatency } from './log-stats.utility';
export {
  formatDuration,
  formatMediaClock,
  formatElapsed,
  formatMilliseconds,
  formatStageDuration,
  formatSpeed,
} from './format-duration.utility';
export {
  formatAppDateTime,
  formatDate,
  formatOptionalIsoDate,
  formatDateTimeSafe,
} from './date.utility';
export { memoryCardPreview } from './memory-card.utility';
export { getThreadDateGroupId, groupThreadsByDate } from './thread-grouping.utility';
export { buildLineageBarProps, toLineageLink } from './thread-lineage.utility';
export { contextSaveOfMessage } from './context-save.utility';
export {
  citationHost,
  citationHref,
  citationIndexFromHref,
  citationsOfMessage,
  safeCitationUrl,
  sameCitations,
} from './message-citation.utility';
export {
  clampQuoteText,
  quoteKey,
  quotesOfMessage,
  readQuotableSelection,
  toQuoteRequest,
} from './message-quote.utility';
export { splitHighlightSegments } from './highlight.utility';
export {
  readPersistedModelViewMode,
  writePersistedModelViewMode,
} from './model-view-storage.utility';
export { buildThreadPreviewSnippet } from './thread-preview-snippet.utility';
export { collectUserMessageHistory, findLastUserMessageContent } from './chat-history.utility';
export {
  compareModelsByRecency,
  parseModelVersion,
  rankModelRecency,
} from './model-recency.utility';
export {
  classifyLoginFailure,
  readLoginBanInfo,
  resolveLoginFailureCopy,
  resolveLoginFormFailureCopy,
} from './login-failure.utility';
export { getHealthStatusColor, untimedServiceLabelKey } from './health-status.utility';
export {
  getDashboardGreetingKey,
  deriveDashboardOperationalState,
} from './dashboard-greeting.utility';
export {
  formatRelativeDate,
  formatShortDateTime,
  formatFileSize,
  formatLatency,
  formatContextTokens,
} from './format.utility';
export { getFileTypeDescriptor, isImageMime, isTextLikeMime } from './file-type-icon.utility';
export { formatTimeAgo } from './relative-time.utility';
export {
  getConnectorStatusDotTone,
  getConnectorStatusLabelKey,
} from './connector-status-style.utility';
export { toFrontendConnectorAuthType } from './connector-preset-auth-type.utility';
export { connectorPresetGroupLabelKey } from './connector-provider-combobox.utility';
export {
  getContextPackItemTypeIcon,
  getContextPackItemTypeTone,
  getContextPackItemTypeLabelKey,
} from './context-pack-item-style.utility';
export { getLifecycleBadgeVariant } from './lifecycle.utility';
export {
  toChainEntryInput,
  buildReorderedEntries,
  buildEntriesWithoutEntry,
  buildEntriesWithAppendedEntry,
} from './router-configuration-entry.utility';
export { diffRouterConfigurations } from './router-configuration-diff.utility';
export { getInitials } from './string.utility';
export {
  languageToLocale,
  localeToLanguage,
  appearanceToTheme,
  themeToAppearance,
} from './preference.utility';
export { showToast } from './toast.utility';
export { detectPlanFeatureGate } from './plan-feature-error.utility';
export { logger } from './logger.utility';
export { estimateCost } from './cost.utility';
export {
  validateMaxTokens,
  validateQualityThreshold,
  validateMaxReRouteAttempts,
} from './thread-settings-validation.utility';
export { isAdmin, hasPermission, hasAnyPermission } from './permissions.utility';
export { requiredPermissionForPath, requiredRequirementForPath } from './route-permission.utility';
export { connectSse } from './sse.utility';
export { isSimpleProgressStreamEvent } from './stream-event-guard.utility';
export { mapVisibleStatusToOrchestrationStatus } from './orchestration-stage.utility';
export {
  encodeModelValue,
  decodeModelValue,
  getLocalModelSpecificationLabels,
  groupedModelsToPickerGroups,
  judgeModelOptionsToPickerGroups,
} from './model-selector.utility';
export { buildAdvancedModelSelectionPayload } from './advanced-model-selection.utility';
export { buildDecomposeStages } from './decompose-stages.utility';
export type { DecomposeStageInputs } from './decompose-stages.utility';
export {
  mapVisibleProgressStageToOrchestrationStage,
  mapVisibleProgressStagesToOrchestrationStages,
} from './pipeline-stage-mapping.utility';
export {
  buildInitialRolePackStages,
  applyStreamEventToRolePackStages,
} from './role-pack-stage-mapping.utility';
export {
  getSystemTheme,
  getStoredTheme,
  resolveTheme,
  applyTheme,
  storeTheme,
} from './theme.utility';
export {
  getImageStatusLabelKey,
  resolveImageUrl,
  isTerminalImageStatus,
  isInProgressImageStatus,
  getImageRuntimeStageKey,
  getSupersedingGenerationId,
  toLatestImageGeneration,
} from './image-generation.utility';
export {
  getFileStatusLabel,
  isTerminalFileStatus,
  isInProgressFileStatus,
  formatFileSizeLabel,
} from './file-generation.utility';
export {
  getFastestModel,
  getBestResponse,
  scoreResponse,
  groupParallelMessages,
  getParallelColClass,
  messageToParallelResponse,
  messagesToParallelResponses,
  getFastestMessage,
} from './parallel.utility';
export {
  buildCompareRankingRows,
  getCompareJudgeNoticeKey,
  getCompareJudgeVerdict,
  getLaneRanking,
  readCompareJudgeVerdict,
  readCompareLaneIndex,
  resolveBestResponse,
} from './compare-judge.utility';
export {
  buildFileDeliveryBadges,
  buildFileDeliveryLine,
  countFileDeliveriesByMode,
  getFileDeliveryModeLabel,
  isFileDeliveryMode,
  buildFileDeliveryTooltip,
  readFileDeliveryFromMetadata,
  resolveFileDelivery,
  getMessageFilesProvidedCount,
} from './file-delivery.utility';
export {
  getEscalationStatusBadgeVariant,
  getEscalationStatusLabel,
  isModelInChain,
} from './escalation.utility';
export type { EscalationStatusBadgeVariant } from './escalation.utility';
export { formatModelSize } from './model-size.utility';
export { resolveSearchBrowserScoreTone } from './search-browser-score-tone.utility';
export { getJudgeReviewFromMessage } from './judge-review.utility';
export { getResearchRunFromMessage } from './research-run.utility';
export {
  getJudgeDecisionLabel,
  getJudgeDecisionTone,
  getJudgeResponseTypeLabel,
} from './judge-referee-display.utility';
export { getProviderPlaceholder } from './research-toggle-display.utility';
export { stringifyPayload, isConnectorStale } from './approval-card.utility';
export { serializeApprovalPayload } from './approval-edit.utility';
export { parsePolicyWeightsJson, formatPolicyWeightsJson } from './policy-weights.utility';
export { prettyJson, toMarkdownJsonBlock } from './json-pretty.utility';
export { groupPermissions } from './permission-group.utility';
export { resolvePlanSubmitLabelKey } from './plan-form.utility';
export { formatTokenCount, formatNullableLimit, computeUsagePercent } from './plan-display.utility';
export { copyTextToClipboard } from './clipboard.utility';
export {
  buildCompareResultMarkdown,
  buildCompareRunMarkdown,
  downloadMarkdownFile,
} from './markdown-export.utility';
export {
  formatTokensPerSecond,
  formatCount,
  formatStreamTokens,
  formatCostUsd,
} from './stream-format.utility';
export { serializeRuntimeEvent } from './runtime-event-serializer.utility';
export {
  resolveRouterTraceLabel,
  resolveRouterTraceReason,
  resolveRouterTraceDescription,
} from './router-trace-label.utility';
export {
  resolveCurrentStageLabel,
  resolveHarnessActorName,
  resolveHarnessStage,
  resolveShownStage,
} from './harness-stage.utility';
export {
  buildBottleneckSegments,
  getStreamMetricsBottleneck,
  type BottleneckSegment,
} from './bottleneck.utility';
export { daysUntilExpiry } from './file-retention.utility';
export { parseKeyCombo, matchesCombo, isMac, getModKeyLabel } from './keyboard-shortcut.utility';
export type { ParsedCombo } from './keyboard-shortcut.utility';
// DELIBERATELY NOT re-exported: './content-registry.utility' and
// './public-comparison.utility'.
//
// Both reach the marketing content constants, which carry ~2.7 MB of
// long-form prose across 13 languages. This barrel is imported by client
// components for small helpers like `logger`, so re-exporting them put all of
// that in the shared client chunk.
//
// Import those two through their deep paths, from SERVER code only.
// Guarded by __tests__/utilities-barrel-weight.test.ts.
// Also not re-exported: './route-visibility.utility'. It calls
// isKnownPublicPathForLocale, so re-exporting it bridged this barrel back to
// the content registry and undid the exclusion above. Its only consumer is the
// edge middleware (proxy.ts), which imports it directly.
export { resolveApiErrorMessage } from './api-error-message.utility';
export { resolveAdminUserCapability } from './admin-user-capability.utility';
export {
  countryFlagEmoji,
  formatAdminTimestamp,
  formatAdminUserFullName,
  formatCountryLabel,
  formatRegistrationIp,
  isValidAdminPhone,
  resolvePresenceState,
} from './admin-user-management.utility';
export { resolveFloatingClearance } from './floating-obstacle-clearance.utility';
export { buildTranscriptSignature } from './transcript-signature.utility';
export {
  resolveChatLimitNotice,
  resolveChatLimitNoticeFromCode,
} from './chat-limit-notice.utility';
export { getStoredReasoning, getStoredReasoningSeconds } from './message-reasoning.utility';
export { resolveThreadSearchState } from './thread-search-state.utility';
export { buildThreadExportFilename, buildThreadMarkdown } from './thread-markdown.utility';
export {
  resolveEmailVerificationCopyKeys,
  resolveEmailVerificationPanelCopy,
  resolveEmailVerificationTone,
} from './email-verification-copy.utility';
export { generatePassword } from './password-generator.utility';
export { evaluatePasswordStrength } from './password-strength.utility';
export { resolvePasswordStrengthPresentation } from './password-strength-presentation.utility';
export { resolveTrialStatusBanner } from './trial-status.utility';
export { getConfiguredSocialLinks } from './social-links.utility';
export {
  buildWebsiteJsonLd,
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  serializeJsonLd,
} from './structured-data.utility';
export {
  formatMinorAmount,
  parseMajorAmountToMinor,
  computeUsageRatio,
  resolveUsageTone,
  computeUsageWindowPercent,
  formatQuotaLimit,
  findPlanPrice,
  isCurrentPlan,
  computeYearlySavingMinor,
  computeIntervalDiscountPercent,
  parseDiscountPercentToBps,
  bpsToPercentInput,
  discountsToInputs,
  isSubscriptionEntitling,
} from './billing.utility';
export { invalidateThreadMessages } from './invalidate-thread-messages.utility';
export { insertSentMessageIntoCache } from './insert-sent-message-into-cache.utility';
export { mergeLatestMessagesPageIntoCache } from './merge-latest-messages-page-into-cache.utility';
export {
  getVideoStatusLabelKey,
  resolveVideoFailureMessage,
  isTerminalVideoStatus,
  isInProgressVideoStatus,
  getSupersedingVideoGenerationId,
  toLatestVideoGeneration,
  isVideoOutputModel,
} from './video-generation.utility';
