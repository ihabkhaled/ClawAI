'use client';

import { CopyrightNoticeLink } from '@/components/common/copyright-notice-link';
import { useTranslation } from '@/lib/i18n';
import type { CopyrightNoticeProps } from '@/types/component.types';

/** The ClawAI copyright notice. Every layout, header, footer and side navigation renders it. */
export function CopyrightNotice(props: CopyrightNoticeProps): React.ReactElement {
  const { t } = useTranslation();

  return <CopyrightNoticeLink {...props} rightsLabel={t('common.allRightsReserved')} />;
}
