import Link from 'next/link';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { AlertVariant } from '@/enums/alert-variant.enum';
import type { HighlightGateNoticeProps } from '@/types/highlight-component.types';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';

/** Why a new job cannot be started. Own jobs and downloads stay available below it. */
export function HighlightGateNotice({
  config,
  t,
}: HighlightGateNoticeProps): React.ReactElement | null {
  if (!config.featureAvailable) {
    return <Alert variant={AlertVariant.Warning} title={t('highlights.gate.featureOff')} />;
  }
  if (config.planAllowed) {
    return null;
  }
  return (
    <Alert
      variant={AlertVariant.Info}
      title={
        config.refusal === null
          ? t('highlights.gate.planBlocked')
          : t(highlightErrorMessageKey(config.refusal))
      }
      action={
        <Button asChild variant="outline" size="sm">
          <Link href={ROUTES.PLAN}>{t('highlights.gate.planLink')}</Link>
        </Button>
      }
    />
  );
}
