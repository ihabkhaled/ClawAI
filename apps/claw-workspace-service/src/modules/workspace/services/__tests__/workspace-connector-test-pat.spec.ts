import { vi } from 'vitest';
import type { RabbitMQService } from '@claw/shared-rabbitmq';

import { WorkspaceProvider } from '../../../../common/enums/workspace-provider.enum';
import { WorkspaceConnectorStatus } from '../../../../common/enums/workspace-connector-status.enum';
import type { WorkspaceAdapterFactory } from '../../adapters/workspace-adapter.factory';
import type { AbuseSignalClient } from '../../clients/abuse-signal.client';
import type { OAuthTokenManager } from '../../managers/oauth-token.manager';
import type { WorkspaceHealthManager } from '../../managers/workspace-health.manager';
import type { WorkspaceSyncManager } from '../../managers/workspace-sync.manager';
import type { WorkspaceConnectorRepository } from '../../repositories/workspace-connector.repository';
import type { ProviderAppConfigService } from '../provider-app-config.service';
import type { WorkspaceEntitlementService } from '../workspace-entitlement.service';
import { WorkspaceConnectorService } from '../workspace-connector.service';

/**
 * TD-040. `POST /workspace/oauth/test-pat` is open to every user who may
 * connect their own tools, and GitLab's adapter sends the PAT to the base URL
 * it is handed. The outbound guard may only be told "this destination is
 * allowed" for an ADMIN-configured base, so a base URL typed into this request
 * is accepted only when an admin already configured that host for the
 * provider. Before this, any user could aim the server at an internal host and
 * read the answer back as CONNECTED / DEGRADED / DISCONNECTED.
 */

const validatePat = vi.fn();
const list = vi.fn();
const reportSsrfRefusal = vi.fn();

function buildService(): WorkspaceConnectorService {
  const factory: Partial<WorkspaceAdapterFactory> = {
    getAdapter: vi.fn().mockReturnValue({ validatePat }),
  };
  const appConfigs: Partial<ProviderAppConfigService> = { list };
  return new WorkspaceConnectorService(
    {} as Partial<WorkspaceConnectorRepository> as WorkspaceConnectorRepository,
    factory as WorkspaceAdapterFactory,
    {} as Partial<OAuthTokenManager> as OAuthTokenManager,
    {} as Partial<WorkspaceHealthManager> as WorkspaceHealthManager,
    {} as Partial<WorkspaceSyncManager> as WorkspaceSyncManager,
    appConfigs as ProviderAppConfigService,
    {} as Partial<RabbitMQService> as RabbitMQService,
    {} as Partial<WorkspaceEntitlementService> as WorkspaceEntitlementService,
    { reportSsrfRefusal } as Partial<AbuseSignalClient> as AbuseSignalClient,
  );
}

describe('WorkspaceConnectorService.testPat — base URL provenance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    validatePat.mockResolvedValue({ status: WorkspaceConnectorStatus.CONNECTED, latencyMs: 1 });
    list.mockResolvedValue([
      { publicConfig: { apiBaseUrl: 'https://gitlab.acme.example/api/v4' } },
      { publicConfig: { siteUrl: 'https://gitlab.other.example' } },
      { publicConfig: null },
    ]);
  });

  it('tests against the provider default when no base URL is given', async () => {
    const result = await buildService().testPat({
      provider: WorkspaceProvider.GITLAB,
      personalAccessToken: 'glpat-x',
    });
    expect(result.status).toBe(WorkspaceConnectorStatus.CONNECTED);
    expect(validatePat).toHaveBeenCalledWith('glpat-x', undefined);
    expect(list).not.toHaveBeenCalled();
  });

  it.each([
    ['apiBaseUrl', 'https://gitlab.acme.example'],
    ['siteUrl', 'https://gitlab.other.example/api/v4'],
  ])('accepts a base URL whose host an admin configured (%s)', async (_field, baseUrl) => {
    await buildService().testPat({
      provider: WorkspaceProvider.GITLAB,
      personalAccessToken: 'glpat-x',
      baseUrl,
    });
    expect(list).toHaveBeenCalledWith(WorkspaceProvider.GITLAB);
    expect(validatePat).toHaveBeenCalledWith('glpat-x', baseUrl);
  });

  it.each([
    ['an internal service', 'http://claw-auth-service:4001'],
    ['a host the user owns', 'https://collector.attacker.example'],
    ['a private address', 'http://10.0.0.8'],
  ])('refuses %s no admin configured, before the PAT is sent', async (_label, baseUrl) => {
    await expect(
      buildService().testPat({
        provider: WorkspaceProvider.GITLAB,
        personalAccessToken: 'glpat-x',
        baseUrl,
      }),
    ).rejects.toMatchObject({ code: 'UNSAFE_BASE_URL' });
    expect(validatePat).not.toHaveBeenCalled();
  });

  describe('SSRF refusal report (ADR-233): only a refused internal base URL the user typed', () => {
    const attempt = (baseUrl: string, actorUserId?: string) =>
      buildService()
        .testPat(
          { provider: WorkspaceProvider.GITLAB, personalAccessToken: 'glpat-x', baseUrl },
          actorUserId,
        )
        .catch(() => null);

    it.each([
      ['http://169.254.169.254', '169.254.169.254'],
      ['http://10.0.0.8', '10.0.0.8'],
      ['http://claw-auth-service:4001', 'claw-auth-service'],
      ['http://127.0.0.1:4001/api/v1', '127.0.0.1'],
      ['https://vault.internal', 'vault.internal'],
    ])('reports the user and only the host for %s', async (baseUrl, host) => {
      await attempt(baseUrl, 'user-7');

      expect(reportSsrfRefusal).toHaveBeenCalledTimes(1);
      expect(reportSsrfRefusal).toHaveBeenCalledWith('user-7', host);
      expect(validatePat).not.toHaveBeenCalled();
    });

    it('does not report a public host that is merely not configured (a typo, not a probe)', async () => {
      await attempt('https://collector.attacker.example', 'user-7');
      expect(reportSsrfRefusal).not.toHaveBeenCalled();
    });

    it('does not report an internal host an admin configured (it is accepted, not refused)', async () => {
      list.mockResolvedValue([{ publicConfig: { siteUrl: 'http://gitlab.internal' } }]);
      await attempt('http://gitlab.internal', 'user-7');
      expect(validatePat).toHaveBeenCalled();
      expect(reportSsrfRefusal).not.toHaveBeenCalled();
    });

    it('does not report when the test runs against the provider default', async () => {
      await buildService().testPat(
        { provider: WorkspaceProvider.GITLAB, personalAccessToken: 'glpat-x' },
        'user-7',
      );
      expect(reportSsrfRefusal).not.toHaveBeenCalled();
    });

    it('hands the reporter no user id when there is none (the client then sends nothing)', async () => {
      await attempt('http://10.0.0.8');
      expect(reportSsrfRefusal).toHaveBeenCalledWith(undefined, '10.0.0.8');
    });

    it('never passes the token or the path to the reporter', async () => {
      await attempt('http://10.0.0.8/secret/path?x=URLSECRET', 'user-7');
      expect(JSON.stringify(reportSsrfRefusal.mock.calls)).not.toMatch(/glpat|secret|URLSECRET/u);
    });
  });

  it('still refuses the cloud metadata address outright', async () => {
    await expect(
      buildService().testPat({
        provider: WorkspaceProvider.GITLAB,
        personalAccessToken: 'glpat-x',
        baseUrl: 'http://169.254.169.254',
      }),
    ).rejects.toMatchObject({ code: 'UNSAFE_BASE_URL' });
    expect(list).not.toHaveBeenCalled();
    expect(validatePat).not.toHaveBeenCalled();
  });
});
