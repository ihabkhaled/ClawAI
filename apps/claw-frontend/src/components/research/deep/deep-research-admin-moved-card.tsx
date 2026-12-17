import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ROUTES } from '@/constants/routes.constants';
import { useTranslation } from '@/lib/i18n';

/** Left on the research budgets page where the Deep research card used to be. */
export function DeepResearchAdminMovedCard(): React.ReactElement {
  const { t } = useTranslation();
  return (
    <Card data-testid="deep-research-moved-card">
      <CardHeader>
        <CardTitle>{t('deepResearchHub.movedCard.title')}</CardTitle>
        <CardDescription>{t('deepResearchHub.movedCard.body')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline">
          <Link href={ROUTES.RESEARCH_DEEP_SETTINGS}>{t('deepResearchHub.movedCard.open')}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
