import type { ReactElement } from 'react';

import type { ChartAxisLabelsProps } from '@/types/observability-explorer.types';
import { placeAxisTicks } from '@/utilities/chart.utility';

/**
 * X-axis labels as HTML under the drawing. Text inside the SVG shrinks with the
 * picture (about 5px on a phone); this keeps its real size at every width.
 */
export function ChartAxisLabels({ ticks }: ChartAxisLabelsProps): ReactElement {
  return (
    <div className="relative h-4 text-xs" data-testid="chart-axis-labels">
      {placeAxisTicks(ticks).map((tick) => (
        <span
          key={tick.key}
          dir="auto"
          title={tick.label}
          className="truncate-fixed absolute top-0"
          style={{ left: `${tick.left}%`, width: `${tick.width}%`, textAlign: tick.align }}
        >
          {tick.label}
        </span>
      ))}
    </div>
  );
}
