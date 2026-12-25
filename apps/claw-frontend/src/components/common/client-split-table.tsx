import { ClientSurface } from '@claw/shared-types';
import type { ReactElement } from 'react';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { ClientSplitTableProps } from '@/types/client-surface.types';
import { formatMicroUsd } from '@/utilities/billing-dashboard.utility';
import { clientSurfaceLabel, codingAgentShare } from '@/utilities/client-surface.utility';

/**
 * Usage by app: the coding agent's share first, then one row per app. The cost
 * column appears only when the rows carry cost (admin views).
 */
export function ClientSplitTable({ lines, t, locale }: ClientSplitTableProps): ReactElement {
  if (lines === undefined || lines.length === 0) {
    return <p className="text-muted-foreground text-xs">{t('clientSurface.splitEmpty')}</p>;
  }
  const share = codingAgentShare(lines);
  const showCost = lines.some((line) => line.costMicroUsd !== undefined);

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium" data-testid="client-split-share">
        {t('clientSurface.splitAgentShare', {
          requests: share.agentRequests.toLocaleString(locale),
          total: share.totalRequests.toLocaleString(locale),
          percent: share.percent,
        })}
      </p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('clientSurface.splitColApp')}</TableHead>
              <TableHead className="text-end">{t('clientSurface.splitColRequests')}</TableHead>
              <TableHead className="text-end">{t('clientSurface.splitColInput')}</TableHead>
              <TableHead className="text-end">{t('clientSurface.splitColOutput')}</TableHead>
              {showCost ? (
                <TableHead className="text-end">{t('clientSurface.splitColCost')}</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.client}>
                <TableCell className="font-medium">{clientSurfaceLabel(line.client, t)}</TableCell>
                <TableCell className="text-end">{line.requests.toLocaleString(locale)}</TableCell>
                <TableCell className="text-end">
                  {line.inputTokens.toLocaleString(locale)}
                </TableCell>
                <TableCell className="text-end">
                  {line.outputTokens.toLocaleString(locale)}
                </TableCell>
                {showCost ? (
                  <TableCell className="text-end whitespace-nowrap">
                    {formatMicroUsd(line.costMicroUsd ?? '0', locale)}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {lines.some((line) => line.client === ClientSurface.UNKNOWN) ? (
        <p className="text-muted-foreground text-xs">{t('clientSurface.splitUnknownNote')}</p>
      ) : null}
    </div>
  );
}
