import { HIGHLIGHT_TIKTOK_SETUP_STEP_KEYS } from '@/constants/highlight-tiktok-app.constants';
import type { AdminHighlightYoutubeStepsProps } from '@/types/highlight-admin.types';

/** The short setup steps at TikTok for Developers, in order. */
export function AdminHighlightTiktokSteps({
  t,
}: AdminHighlightYoutubeStepsProps): React.ReactElement {
  return (
    <details className="border-border rounded-lg border p-3">
      <summary className="touch:min-h-11 cursor-pointer text-sm font-medium">
        {t('highlights.admin.tiktokStepsTitle')}
      </summary>
      <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm">
        {HIGHLIGHT_TIKTOK_SETUP_STEP_KEYS.map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
    </details>
  );
}
