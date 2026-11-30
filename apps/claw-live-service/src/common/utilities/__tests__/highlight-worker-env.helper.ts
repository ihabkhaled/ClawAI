import { HIGHLIGHT_WORKER_FORBIDDEN_ENV } from '../../constants/highlight-worker-access.constants';

/** A test value built at run time: never a literal that looks like a secret. */
export function testWorkerToken(): string {
  return Array.from({ length: 4 }, (_unused, index) => `w${String(index)}-abcdefghij`).join('');
}

/** Exactly what the production highlight-worker gets; everything forbidden is blank. */
export function highlightWorkerTestEnv(): Record<string, string> {
  return {
    ...Object.fromEntries(HIGHLIGHT_WORKER_FORBIDDEN_ENV.map((name) => [name, ''])),
    LIVE_ROLE: 'highlight-worker',
    LIVE_DATABASE_URL: 'postgresql://claw_highlight_worker@localhost:5432/claw_live',
    LIVE_SERVICE_URL: 'http://live.test',
    HIGHLIGHT_EGRESS_URL: 'http://egress.test:3128',
    HIGHLIGHT_WORKER_TOKEN: testWorkerToken(),
  };
}
