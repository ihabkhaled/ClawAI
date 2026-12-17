import Link from 'next/link';

import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchAvailability } from '@/enums/deep-research.enum';
import type { DeepResearchAdminNoticeProps } from '@/types/deep-research-hub.types';

/**
 * Told to administrators only (the server sends the state to nobody else): the feature is off, or on for admins
 * only, with a link to the switch. Nothing is drawn for Everyone or for a person who was not told.
 */
export function DeepResearchAdminNotice({
  t,
  availability,
}: DeepResearchAdminNoticeProps): React.ReactElement | null {
  if (
    availability !== DeepResearchAvailability.OFF &&
    availability !== DeepResearchAvailability.ADMINS
  ) {
    return null;
  }
  const off = availability === DeepResearchAvailability.OFF;
  const copy = off ? 'deepResearchHub.offNotice' : 'deepResearchHub.previewNotice';
  return (
    <div
      role="status"
      className="border-primary/40 bg-primary/5 rounded border p-3 text-sm"
      data-testid={off ? 'deep-admin-off-notice' : 'deep-admin-preview-notice'}
    >
      <p className="font-medium">{t(`${copy}.title`)}</p>
      <p className="text-muted-foreground mt-1">{t(`${copy}.body`)}</p>
      <Link
        href={ROUTES.RESEARCH_DEEP_SETTINGS}
        className="text-primary mt-2 inline-block underline"
        data-testid="deep-admin-notice-link"
      >
        {t(`${copy}.open`)}
      </Link>
    </div>
  );
}
