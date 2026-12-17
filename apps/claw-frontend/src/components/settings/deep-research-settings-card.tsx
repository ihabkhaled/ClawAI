'use client';

import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ROUTES } from '@/constants/routes.constants';
import { useDeepResearchEntry } from '@/hooks/research/use-deep-research-offered';
import { useTranslation } from '@/lib/i18n';
import { allowanceLineOf, allowanceOf } from '@/utilities/deep-research-allowance.utility';

/**
 * Your Deep research allowance on the settings page: what is left this month and a link to the page. Drawn only
 * while the feature is on for this person; nothing at all while it is off, admins only or not on their plan.
 */
export function DeepResearchSettingsCard(): React.ReactElement | null {
  const { t, locale } = useTranslation();
  const { offered, eligibility } = useDeepResearchEntry();
  if (!offered || eligibility?.available !== true) {
    return null;
  }
  const allowance = allowanceOf(eligibility);
  const line = allowance === null ? null : allowanceLineOf(allowance, locale);
  return (
    <Card data-testid="settings-deep-research">
      <CardHeader>
        <CardTitle className="text-lg">{t('deepResearchHub.settingsCard.title')}</CardTitle>
        <CardDescription>{t('deepResearchHub.settingsCard.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        {line === null ? null : (
          <p className="text-sm" data-testid="settings-deep-research-allowance">
            {t(line.key, line.params)}
          </p>
        )}
        <Button asChild variant="outline">
          <Link href={ROUTES.DEEP_RESEARCH}>{t('deepResearchHub.settingsCard.open')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
