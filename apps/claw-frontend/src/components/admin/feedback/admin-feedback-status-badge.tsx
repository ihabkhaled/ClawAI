'use client';

import { Badge } from '@/components/ui/badge';
import { FEEDBACK_STATUS_BADGE_CLASSES } from '@/constants/feedback.constants';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { AdminFeedbackStatusBadgeProps } from '@/types/feedback-props.types';
import { feedbackStatusLabelKey } from '@/utilities/feedback-label.utility';

export function AdminFeedbackStatusBadge({ status }: AdminFeedbackStatusBadgeProps) {
  const { t } = useTranslation();

  return (
    <Badge
      variant="outline"
      className={cn('whitespace-nowrap', FEEDBACK_STATUS_BADGE_CLASSES[status])}
    >
      {t(feedbackStatusLabelKey(status))}
    </Badge>
  );
}
