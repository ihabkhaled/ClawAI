import { HIGHLIGHT_YOUTUBE_SETUP_STEP_KEYS } from '@/constants/highlight-youtube-app.constants';
import type { AdminHighlightYoutubeStepsProps } from '@/types/highlight-admin.types';

/** The short setup steps in Google Cloud, in order. */
export function AdminHighlightYoutubeSteps({
  t,
}: AdminHighlightYoutubeStepsProps): React.ReactElement {
  return (
    <details className="border-border rounded-lg border p-3" open>
      <summary className="touch:min-h-11 cursor-pointer text-sm font-medium">
        {t('featureAccess.youtubeSetup.stepsTitle')}
      </summary>
      <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm">
        {HIGHLIGHT_YOUTUBE_SETUP_STEP_KEYS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
    </details>
  );
}
