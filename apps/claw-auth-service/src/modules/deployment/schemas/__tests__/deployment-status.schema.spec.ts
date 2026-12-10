import { deploymentStatusSchema } from '../deployment-status.schema';

const SHA = 'a'.repeat(40);
// Loaded as raw text through Vite, so no file path is built at run time.
const DEPLOY_SCRIPTS = import.meta.glob<string>('../../../../../../../scripts/deploy-prod.sh', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const SCRIPT_FAILURE_CODE = /DEPLOYMENT_FAILURE_CODE="([A-Z_]+)"/g;

const failedStatus = (failureCode: string): unknown => ({
  schemaVersion: 1,
  state: 'failed',
  phase: 'building',
  targetSha: SHA,
  previousSha: null,
  deployedSha: null,
  version: null,
  services: ['auth-service'],
  currentService: null,
  startedAt: '2026-12-11T10:00:00Z',
  updatedAt: '2026-12-11T10:30:00Z',
  completedAt: '2026-12-11T10:30:00Z',
  workflowUrl: null,
  failureCode,
});

describe('deploymentStatusSchema failureCode', () => {
  const script = Object.values(DEPLOY_SCRIPTS).join('');
  const scriptCodes = [...script.matchAll(SCRIPT_FAILURE_CODE)].map((match) => String(match[1]));

  it('finds the codes the deploy script writes', () => {
    expect(scriptCodes).toContain('BUILD_STALLED');
  });

  it.each([...scriptCodes, 'DEPLOYMENT_RESET'])('accepts %s', (code) => {
    expect(deploymentStatusSchema.safeParse(failedStatus(code)).success).toBe(true);
  });

  it('refuses a code nobody writes', () => {
    expect(deploymentStatusSchema.safeParse(failedStatus('rm -rf /')).success).toBe(false);
  });
});
