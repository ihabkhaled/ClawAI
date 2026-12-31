import { PlanLimitMessage } from '@/components/billing/plan-limit-message';
import { ImageCancelledState } from '@/components/chat/image-cancelled-state';
import { ImageCompletedState } from '@/components/chat/image-completed-state';
import { ImageErrorState } from '@/components/chat/image-error-state';
import { ImageLoadingState } from '@/components/chat/image-loading-state';
import { ImageGenerationStatus } from '@/enums';
import { PlanLimitMessageKey } from '@/enums/plan-limit-message-key.enum';
import { useAuthenticatedImage } from '@/hooks/chat/use-authenticated-image';
import { useImageGenerationBubbleState } from '@/hooks/chat/use-image-generation-bubble-state';
import { useTranslation } from '@/lib/i18n';
import { getImageStatusLabelKey, isInProgressImageStatus } from '@/utilities';
import { isPlanLimitCode } from '@/utilities/plan-limit.utility';

export function ImageGenerationBubble({
  generationId,
  prompt,
  isAutoMode,
}: {
  generationId: string;
  prompt: string;
  isAutoMode?: boolean;
}) {
  const { t } = useTranslation();
  const {
    generation,
    stageText,
    handleRetry,
    handleRetryWithModel,
    canCancel,
    isCancelling,
    handleCancel,
    onEditRegion,
  } = useImageGenerationBubbleState({ generationId });
  const firstAsset = generation?.assets?.[0];
  const { blobUrl, hasFailed, reload } = useAuthenticatedImage(
    generation?.status === ImageGenerationStatus.COMPLETED ? firstAsset?.url : undefined,
  );

  const atPlanLimit = isPlanLimitCode(generation?.errorCode);

  return (
    <div className="my-2">
      {!generation || isInProgressImageStatus(generation.status) ? (
        <ImageLoadingState
          status={t(getImageStatusLabelKey(generation?.status))}
          prompt={prompt}
          provider={generation?.provider}
          model={generation?.model}
          stageText={stageText}
          onCancel={canCancel ? handleCancel : undefined}
          cancelLabel={t(isCancelling ? 'chat.imageCancelling' : 'chat.imageCancel')}
          cancelAriaLabel={t('chat.imageCancelAria')}
          isCancelling={isCancelling}
        />
      ) : null}
      {generation?.status === ImageGenerationStatus.FAILED ||
      generation?.status === ImageGenerationStatus.TIMED_OUT ? (
        <ImageErrorState
          status={t(getImageStatusLabelKey(generation.status))}
          error={
            atPlanLimit ? (
              <PlanLimitMessage messageKey={PlanLimitMessageKey.Short} t={t} />
            ) : (
              generation.errorMessage
            )
          }
          provider={generation.provider}
          model={generation.model}
          onRetry={atPlanLimit ? undefined : handleRetry}
          showModelPicker={isAutoMode && !atPlanLimit}
          onRetryWithModel={handleRetryWithModel}
        />
      ) : null}
      {generation?.status === ImageGenerationStatus.CANCELLED ? (
        <ImageCancelledState
          label={t('chat.generationCancelled')}
          retryLabel={t('common.retry')}
          onRetry={handleRetry}
        />
      ) : null}
      {generation?.status === ImageGenerationStatus.COMPLETED && blobUrl ? (
        <ImageCompletedState blobUrl={blobUrl} prompt={prompt} onEditRegion={onEditRegion} />
      ) : null}
      {generation?.status === ImageGenerationStatus.COMPLETED && !blobUrl && hasFailed ? (
        <ImageCancelledState
          label={t('chat.attachment.unavailable')}
          retryLabel={t('common.retry')}
          onRetry={reload}
        />
      ) : null}
      {generation?.status === ImageGenerationStatus.COMPLETED && !blobUrl && !hasFailed ? (
        <ImageLoadingState status={t('chat.loadingImage')} prompt={prompt} />
      ) : null}
    </div>
  );
}
