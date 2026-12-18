import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { ResearchCatalogProbeRunKind } from '@/enums/research-catalog-probe-run-kind.enum';
import { useResearchCatalogProbeRuns } from '@/hooks/research/use-research-catalog-probe-runs';
import { useResearchCatalogToolsText } from '@/hooks/research/use-research-catalog-tools-text';

/** "Probe the whole catalogue": start, watch the progress and cancel. The worker container does the visiting. */
export function ResearchCatalogProbeRunPanel(): React.ReactElement {
  const { text, fill } = useResearchCatalogToolsText();
  const runs = useResearchCatalogProbeRuns(true);
  const [country, setCountry] = useState('');
  const words = text.probeRun;
  const latest = runs.latest;
  const percent =
    latest === null || latest.total === 0 ? 0 : Math.min(100, (latest.done / latest.total) * 100);

  return (
    <div className="space-y-3 rounded border p-3" data-testid="research-catalog-probe-run">
      <div>
        <h4 className="font-medium">{words.title}</h4>
        <p className="text-muted-foreground text-sm">{words.description}</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-sm">
          <span>{words.countryLabel}</span>
          <Input
            value={country}
            maxLength={2}
            onChange={(event) => setCountry(event.target.value)}
            className="w-24"
            dir="ltr"
            data-testid="research-catalog-probe-run-country"
          />
        </label>
        <Button
          disabled={runs.isActive || runs.isStarting}
          onClick={() => void runs.start(country)}
          data-testid="research-catalog-probe-run-start"
        >
          {runs.isStarting ? words.starting : words.start}
        </Button>
        {runs.isActive ? (
          <Button
            variant="outline"
            onClick={() => void runs.cancel()}
            data-testid="research-catalog-probe-run-cancel"
          >
            {words.cancel}
          </Button>
        ) : null}
      </div>
      {runs.startFailed ? (
        <p role="alert" className="text-destructive text-sm">
          {words.startFailed}
        </p>
      ) : null}
      {latest === null ? (
        <p className="text-muted-foreground text-sm">{words.noRuns}</p>
      ) : (
        <div
          className="space-y-1 text-sm"
          role="status"
          data-testid="research-catalog-probe-run-progress"
        >
          <p className="font-medium">
            {words.statuses[latest.status]}
            {latest.kind === ResearchCatalogProbeRunKind.NIGHTLY ? ` - ${words.nightly}` : ''}
          </p>
          <Progress value={percent} />
          <p>
            {fill(words.progress, {
              done: latest.done,
              total: latest.total,
              readable: latest.readable,
              failed: latest.failed,
            })}
          </p>
          {latest.cancelRequested && runs.isActive ? <p>{words.stopping}</p> : null}
        </div>
      )}
    </div>
  );
}
