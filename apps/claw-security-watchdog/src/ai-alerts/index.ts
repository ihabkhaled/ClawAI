import { getInterServiceAuthToken } from '../alerting/config';
import { logger } from '../shared/logger';
import { AI_AUTO_TICK_MS } from './ai-alerts.constants';
import type { AiAnalysisStore, AiSettingsStore, AiUsageStore } from './ai-alerts.types';
import { AlertAnalyst } from './alert-analyst';
import { getConnectorServiceUrl } from './ai-alerts.config';
import { createConnectorModelCaller } from './connector-model-caller';
import {
  MongoAiAlertSource,
  MongoAiAnalysisStore,
  MongoAiSettingsStore,
  MongoAiUsageStore,
} from './mongo-ai-stores';

export interface AiAlertsRuntime {
  analyst: AlertAnalyst;
  settings: AiSettingsStore;
  usage: AiUsageStore;
  analyses: AiAnalysisStore;
}

const shared: { runtime: AiAlertsRuntime | null } = { runtime: null };

export function getAiAlertsRuntime(): AiAlertsRuntime {
  if (shared.runtime === null) {
    const settings = new MongoAiSettingsStore();
    const usage = new MongoAiUsageStore();
    const analyses = new MongoAiAnalysisStore();
    const analyst = new AlertAnalyst({
      settings,
      usage,
      analyses,
      alerts: new MongoAiAlertSource(),
      callModel: createConnectorModelCaller({
        connectorUrl: getConnectorServiceUrl(),
        serviceToken: getInterServiceAuthToken(),
      }),
    });
    shared.runtime = { analyst, settings, usage, analyses };
  }
  return shared.runtime;
}

/** Looks for new high alerts once a minute. Does nothing while the switch is off (the default). */
export function start(runtime: AiAlertsRuntime = getAiAlertsRuntime()): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void runtime.analyst
      .analyseNewAlerts()
      .catch((error: unknown) => {
        logger.warn({ error: String(error) }, 'ai-alerts: tick failed');
      })
      .finally(() => {
        running = false;
      });
  }, AI_AUTO_TICK_MS);
  timer.unref();
  return () => clearInterval(timer);
}
