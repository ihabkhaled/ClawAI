import { ComposerEffortChip } from '@/components/chat/composer-effort-chip';
import { ComposerPlusMenu } from '@/components/chat/composer-plus-menu';
import { ComposerResearchChip } from '@/components/chat/composer-research-chip';
import { CreditIndicator } from '@/components/chat/credit-indicator';
import { ModelSelector } from '@/components/chat/model-selector';
import { VoiceVideoRecorder } from '@/components/chat/voice-video-recorder';
import { DEEP_RESEARCH_SURFACE_SUPPORT } from '@/constants/deep-research-chat.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { ResearchSurface } from '@/enums/research-surface.enum';
import type { ComposerToolbarProps } from '@/types';

/**
 * The quiet row under the composer's textarea: ONE round "+" menu (attach, context,
 * tools), which model answers, a chip for the active research mode, the recorder and
 * what the wallet holds. Everything else lives behind the "+" so the row stays calm.
 *
 * Pure render. Every decision — which variant each control takes, whether the
 * credit badge is shown at all — is made in useMessageComposer, so this file
 * calls no hooks.
 *
 * The recorder sits outside the scrolling part, so it is always reachable at 390px.
 *
 * The row scrolls sideways rather than wrapping. Wrapping was the old
 * behaviour and it silently doubled the composer's height the moment a
 * provider name grew, which is exactly the failure this redesign exists to
 * remove: the conversation must never lose a line because a label got longer.
 *
 * `scrollbar-none` because the overflow is usually a couple of pixels and a
 * classic scrollbar is 15px tall — it drew a grey bar across the composer card
 * to report less overflow than it occupied. Every control here has a keyboard
 * tab stop, so hiding the bar hides an affordance, not access.
 *
 * `scroll-fade-inline-end` puts the affordance back without costing the row a
 * single vertical pixel — the last few pixels fade, so a clipped control reads
 * as "there is more this way" rather than as a broken control. Without it, the
 * research select cut mid-word against the send button on a 375px screen and
 * looked like a layout bug. The fade covers the last 1.5rem whether or not anything is
 * clipped, so on a phone the row ends with that much room (`max-sm:pe-6`).
 */
export function ComposerToolbar({
  selectedModel,
  onModelChange,
  disabled,
  controlVariant,
  showModelLabel,
  selectedFileIds,
  onSelectedFileIdsChange,
  ingestFiles,
  isUploadingAttachment,
  onRecorded,
  canSendAudio,
  canSendVideo,
  canResearch,
  research,
  onResearchChange,
  researchProviders,
  isResearchProvidersLoading,
  threadId,
  draft,
  showCredit,
  onInsertPrompt,
}: ComposerToolbarProps): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
      <div className="scroll-fade-inline-end flex min-w-0 flex-1 scrollbar-none items-center gap-1 overflow-x-auto py-0.5 max-sm:pe-6 sm:gap-2">
        <ComposerPlusMenu
          disabled={disabled}
          selectedFileIds={selectedFileIds}
          onSelectedFileIdsChange={onSelectedFileIdsChange}
          ingestFiles={ingestFiles}
          isUploadingAttachment={isUploadingAttachment}
          canResearch={canResearch}
          research={research}
          onResearchChange={onResearchChange}
          researchProviders={researchProviders}
          isResearchProvidersLoading={isResearchProvidersLoading}
          deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.CHAT]}
          threadId={threadId}
          draft={draft}
          onInsertPrompt={onInsertPrompt}
          effortModel={selectedModel}
        />
        <ModelSelector
          value={selectedModel}
          onChange={onModelChange}
          disabled={disabled}
          variant={controlVariant}
          showLabel={showModelLabel}
        />
        <ComposerEffortChip effortModel={selectedModel} />
        {/* Only while research is on: a chip naming the mode, opening the same panel as the
            "+" menu. Research off leaves the row without a globe at all. */}
        {canResearch && research.mode !== ResearchMode.NONE ? (
          <ComposerResearchChip
            value={research}
            providers={researchProviders}
            isProvidersLoading={isResearchProvidersLoading}
            onChange={onResearchChange}
            disabled={disabled}
            deepResearch={DEEP_RESEARCH_SURFACE_SUPPORT[ResearchSurface.CHAT]}
          />
        ) : null}
        {/* Renders nothing when the account is not metered, so an admin or a
            disabled kill switch sees the composer exactly as before. */}
        {showCredit ? <CreditIndicator /> : null}
      </div>
      {/* Outside the scrolling part: on a phone the microphone and camera were pushed off the edge. */}
      <div className="flex min-w-0 items-center">
        <VoiceVideoRecorder
          canSendAudio={canSendAudio}
          canSendVideo={canSendVideo}
          onRecorded={onRecorded}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
