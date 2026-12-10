export interface SelfTestConfig {
  /** Origin of the edge inside the network, e.g. `https://nginx`. null = the self-test is off. */
  edgeUrl: string | null;
  intervalMs: number;
}

const DEFAULT_INTERVAL_MS = 60 * 60_000;
const MIN_INTERVAL_MS = 60_000;
/** The largest delay a Node timer accepts; anything longer fires at once. */
const MAX_INTERVAL_MS = 2_147_483_647;

export function loadSelfTestConfig(env: NodeJS.ProcessEnv = process.env): SelfTestConfig {
  const edgeUrl = env['WATCHDOG_SELF_TEST_URL']?.trim() ?? '';
  const interval = Number.parseInt(env['WATCHDOG_SELF_TEST_INTERVAL_MS'] ?? '', 10);
  const usable = interval >= MIN_INTERVAL_MS && interval <= MAX_INTERVAL_MS;
  return {
    edgeUrl: edgeUrl === '' ? null : edgeUrl,
    intervalMs: usable ? interval : DEFAULT_INTERVAL_MS,
  };
}
