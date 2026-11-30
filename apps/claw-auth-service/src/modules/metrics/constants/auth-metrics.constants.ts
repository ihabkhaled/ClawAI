import { ClientSurface } from '@claw/shared-types';
import { type CounterDefinition } from '@claw/shared-utilities';

/**
 * auth-service's metrics by client (shared meter). The only label is the app,
 * from a fixed enum - never a user, session, model or address (rules/19).
 */
export const MODEL_REQUESTS_BY_CLIENT_METRIC: CounterDefinition = {
  name: 'claw_auth_model_requests_total',
  help: 'Model calls recorded on the quota meter, by the app that asked (ClientSurface).',
  labels: { client: Object.values(ClientSurface) },
};

export const ONLINE_USERS_METRIC_NAME = 'claw_auth_online_users';

export const ONLINE_USERS_METRIC_HEADER: readonly string[] = [
  `# HELP ${ONLINE_USERS_METRIC_NAME} Accounts seen in the last 5 minutes, by app. One account can be online on several apps. Every replica reports the same figure: use max, not sum.`,
  `# TYPE ${ONLINE_USERS_METRIC_NAME} gauge`,
];
