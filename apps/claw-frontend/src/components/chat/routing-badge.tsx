import { Badge } from '@/components/ui/badge';
import { ROUTING_MODE_LABEL_KEYS } from '@/constants';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { RoutingBadgeProps } from '@/types';

export function RoutingBadge({ mode, className }: RoutingBadgeProps) {
  const { t } = useTranslation();
  return (
    <Badge variant="secondary" className={cn('text-xs', className)}>
      {t(ROUTING_MODE_LABEL_KEYS[mode])}
    </Badge>
  );
}
