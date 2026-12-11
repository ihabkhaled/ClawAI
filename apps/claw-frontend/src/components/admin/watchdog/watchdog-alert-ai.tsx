import type { ReactElement } from 'react';

import { WatchdogAiAnalysisCard } from '@/components/admin/watchdog/watchdog-ai-analysis-card';
import { Button } from '@/components/ui/button';
import { useWatchdogAlertAi } from '@/hooks/admin/use-watchdog-alert-ai';
import type { WatchdogAlertAiProps } from '@/types/watchdog-response.types';

/** The AI section of an expanded alert. Nothing shows while AI analysis is off and never ran. */
export function WatchdogAlertAi({ alertId, t }: WatchdogAlertAiProps): ReactElement | null {
  const ai = useWatchdogAlertAi(alertId);
  const data = ai.data;
  const analysis = data?.analysis ?? null;
  if (data === null || (!data.enabled && analysis === null)) {
    return null;
  }
  return (
    <section className="border-border bg-card flex flex-col gap-2 rounded-md border p-2">
      <h4 className="font-semibold">{t('adminWatchdog.ai.alertTitle')}</h4>
      <p className="text-muted-foreground">{t('adminWatchdog.ai.advisory')}</p>
      {analysis === null ? null : <WatchdogAiAnalysisCard analysis={analysis} t={t} />}
      {data.enabled ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11 self-start"
          onClick={ai.analyse}
          disabled={ai.isAnalysing}
        >
          {t(ai.isAnalysing ? 'adminWatchdog.ai.analysing' : 'adminWatchdog.ai.analyse')}
        </Button>
      ) : null}
    </section>
  );
}
