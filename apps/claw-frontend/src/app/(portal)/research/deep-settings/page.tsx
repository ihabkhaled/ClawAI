'use client';

import { PageHeader } from '@/components/common/page-header';
import { DeepResearchAdminHub } from '@/components/research/deep/deep-research-admin-hub';
import { useTranslation } from '@/lib/i18n';

export default function DeepResearchSettingsPage(): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-6 p-4 md:p-6">
      <PageHeader
        title={t('deepResearchHub.title')}
        description={t('deepResearchHub.description')}
      />
      <DeepResearchAdminHub />
    </div>
  );
}
