import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { DeepDashboardStatProps } from '@/types/deep-research-dashboard.types';

/** One figure with its label; numbers keep their own direction inside right-to-left text. */
export function DeepDashboardStat({
  label,
  value,
  hint,
}: DeepDashboardStatProps): React.ReactElement {
  return (
    <Card>
      <CardHeader className="p-4 pb-1">
        <CardTitle className="text-muted-foreground text-xs font-medium sm:text-sm">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-0">
        <div className="text-2xl font-bold tracking-tight">
          <bdi>{value}</bdi>
        </div>
        {hint === undefined ? null : <p className="text-muted-foreground mt-1 text-xs">{hint}</p>}
      </CardContent>
    </Card>
  );
}
