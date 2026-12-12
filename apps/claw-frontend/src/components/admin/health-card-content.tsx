import { HealthStatus, ServiceStatus } from '@/enums';
import { useDisplayLocale } from '@/hooks/use-display-locale';
import { cn } from '@/lib/utils';
import type { HealthCardContentProps } from '@/types';
import { getHealthStatusColor } from '@/utilities';
import { formatStageDuration } from '@/utilities/format-duration.utility';

export function HealthCardContent({
  isLoading,
  isError,
  health,
  t,
}: HealthCardContentProps): React.ReactElement {
  const locale = useDisplayLocale();
  if (isLoading) {
    return <p className="text-muted-foreground text-sm">{t('admin.checkingServices')}</p>;
  }

  if (isError || !health) {
    return <p className="text-muted-foreground text-sm">{t('admin.healthUnreachable')}</p>;
  }

  return (
    <div className="space-y-2">
      {health.services.map((svc) => (
        <div key={svc.name} className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-block h-2 w-2 rounded-full',
                getHealthStatusColor(
                  svc.status === ServiceStatus.UP ? HealthStatus.HEALTHY : HealthStatus.UNHEALTHY,
                ),
              )}
            />
            <span>{svc.name}</span>
          </div>
          <span className="text-muted-foreground">
            {svc.responseTimeMs !== null
              ? formatStageDuration(svc.responseTimeMs, locale)
              : t('common.down')}
          </span>
        </div>
      ))}
    </div>
  );
}
