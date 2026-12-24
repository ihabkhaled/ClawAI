import { useTranslation } from '@/lib/i18n';
import type { VideoProjectRefundView } from '@/types/video-project.types';
import { formatVideoProjectAmount } from '@/utilities/video-project.utility';

/**
 * What came back when a video ended early: the money returned to the credit wallet and, on the Free plan,
 * the monthly video place. Both figures are the server's; nothing is computed or promised here.
 */
export function VideoProjectRefund({
  refund,
}: {
  refund: VideoProjectRefundView;
}): React.ReactElement {
  const { t, locale } = useTranslation();
  return (
    <div
      className="text-muted-foreground mt-1 text-xs break-words"
      data-testid="video-project-refund"
    >
      {refund.micros > 0 ? (
        <p>
          {t('videoProject.refund.given', {
            amount: formatVideoProjectAmount(refund.micros, locale),
          })}
        </p>
      ) : null}
      {refund.placeGivenBack ? <p>{t('videoProject.refund.place')}</p> : null}
    </div>
  );
}
