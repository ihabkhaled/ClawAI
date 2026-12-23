import { describe, expect, it, vi } from 'vitest';

import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { ConnectionErrorCode } from '../../../../common/enums/connection-error-code.enum';
import { McpTransport } from '../../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../../common/enums/runtime-kind.enum';
import { ToolPermission } from '../../../../common/enums/tool-permission.enum';
import { MCP_REMOTE_INPUT } from '../../../runtime/__tests__/runtime-fixtures';
import { ConnectionPresenterManager } from '../../managers/connection-presenter.manager';
import { PlatformReadinessManager } from '../../managers/platform-readiness.manager';
import {
  type ConnectableEntryRecord,
  type OwnedInstallRecord,
} from '../../types/platform-connections.types';
import { PlatformConnectionsService } from '../platform-connections.service';

const ME = 'user-me';
const LIST_MAX = 123;
const OTHER = 'user-other';
const TOOL = {
  title: 'A tool',
  description: 'Does a thing.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  scopes: [],
};

function manifestOf(auth: Record<string, unknown>, names = ['search', 'drop_table', 'create']) {
  const risks: Record<string, RiskLevel> = {
    search: RiskLevel.READ,
    drop_table: RiskLevel.DESTRUCTIVE,
    create: RiskLevel.WRITE,
  };
  return {
    ...MCP_REMOTE_INPUT,
    runtime: {
      kind: RuntimeKind.MCP_REMOTE,
      server: {
        url: 'https://mcp.vendor.example.com/mcp',
        transport: McpTransport.STREAMABLE_HTTP,
      },
    },
    auth,
    tools: names.map((name) => ({ ...TOOL, name, riskLevel: risks[name] ?? RiskLevel.WRITE })),
  };
}

const BEARER = { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' };

function entry(slug: string, auth: Record<string, unknown> = BEARER): ConnectableEntryRecord {
  return {
    id: `entry-${slug}`,
    slug,
    category: 'code',
    iconKey: 'plug',
    translations: {},
    manifest: manifestOf(auth),
    disabledTools: [],
  };
}

function install(
  userSlug: string,
  extra: Partial<OwnedInstallRecord> = {},
): OwnedInstallRecord & { owner: string } {
  return {
    owner: ME,
    installId: `install-${userSlug}`,
    pluginId: `entry-${userSlug}`,
    slug: userSlug,
    hasCredential: true,
    consents: [],
    permissions: [],
    installTools: [],
    ...extra,
  };
}

function build(entries: ConnectableEntryRecord[], installs: Array<ReturnType<typeof install>>) {
  const saved: Array<Record<string, unknown>> = [];
  const repository = {
    findConnectable: vi.fn(async (_limit: number) => entries),
    findOwnedInstalls: vi.fn(async (userId: string, _limit: number) =>
      installs.filter((row) => row.owner === userId),
    ),
    findOwnedInstall: vi.fn(
      async (userId: string, slug: string) =>
        installs.find((row) => row.owner === userId && row.slug === slug) ?? null,
    ),
    slugsWithApp: vi.fn(async () => new Set<string>()),
    savePermission: vi.fn(async (input: Record<string, unknown>) => {
      saved.push(input);
    }),
    deleteInstall: vi.fn(async (userId: string, installId: string) =>
      installs.some((row) => row.owner === userId && row.installId === installId),
    ),
  };
  const calls: string[] = [];
  const tokens = {
    revokeAtProvider: vi.fn(async () => {
      calls.push('revoke');
    }),
  };
  repository.deleteInstall.mockImplementation(async (userId: string, installId: string) => {
    calls.push('delete');
    return installs.some((row) => row.owner === userId && row.installId === installId);
  });
  const refresh = vi.fn(async () => 'STORED');
  const service = new PlatformConnectionsService(
    repository as never,
    new PlatformReadinessManager(repository as never),
    new ConnectionPresenterManager(),
    { refresh } as never,
    tokens as never,
    { loadConnectionsListMax: vi.fn(async () => LIST_MAX) } as never,
  );
  return { service, repository, saved, tokens, calls, refresh };
}

async function code(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
    return undefined;
  } catch (error) {
    return (error as { getResponse?: () => { errorCode?: string } }).getResponse?.().errorCode;
  }
}

describe('PlatformConnectionsService.list', () => {
  const oauthEntry = entry('needs-app', {
    kind: AuthKind.OAUTH2_PKCE,
    oauth: {
      authorizeUrl: 'https://vendor.example.com/authorize',
      tokenUrl: 'https://vendor.example.com/token',
      scopes: ['read'],
      pkce: true,
    },
  });

  it('shows a user only the platforms that are ready, with their own state', async () => {
    const { service } = build([entry('plain'), oauthEntry], [install('plain')]);
    const rows = await service.list(ME, false, 'en' as never);
    expect(rows.map((row) => row.slug)).toEqual(['plain']);
    expect(rows[0]?.connected).toBe(true);
    expect(rows[0]?.tools.map((tool) => tool.name)).toEqual(['search', 'drop_table', 'create']);
  });

  it('shows an admin the platform whose app is not set up, flagged', async () => {
    const { service } = build([oauthEntry], []);
    const rows = await service.list(ME, true, 'en' as never);
    expect(rows[0]).toMatchObject({ slug: 'needs-app', needsAdminSetup: true, connected: false });
  });

  it('reads both lists with the admin connections.listMax limit', async () => {
    const { service, repository } = build([entry('plain')], [install('plain')]);
    await service.list(ME, false, 'en' as never);
    expect(repository.findConnectable).toHaveBeenCalledWith(LIST_MAX);
    expect(repository.findOwnedInstalls).toHaveBeenCalledWith(ME, LIST_MAX);
  });

  it('never shows another user their connection', async () => {
    const { service } = build([entry('plain')], [{ ...install('plain'), owner: OTHER }]);
    const rows = await service.list(ME, false, 'en' as never);
    expect(rows[0]).toMatchObject({ connected: false, installId: null });
  });

  it('carries nothing secret in what it returns', async () => {
    const { service } = build([oauthEntry, entry('plain')], [install('plain')]);
    const text = JSON.stringify(await service.list(ME, true, 'en' as never));
    expect(text).not.toMatch(/secret|ciphertext|token":|clientSecret/i);
  });
});

describe('PlatformConnectionsService.setPermission', () => {
  it('404s for another user\u2019s connection', async () => {
    const { service, saved } = build([entry('plain')], [{ ...install('plain'), owner: OTHER }]);
    const result = await code(
      service.setPermission(ME, 'plain', {
        toolName: 'search',
        permission: ToolPermission.ALWAYS,
        confirmDestructive: false,
      }),
    );
    expect(result).toBe(ConnectionErrorCode.NOT_FOUND);
    expect(saved).toEqual([]);
  });

  it('404s for a tool the platform does not list', async () => {
    const { service } = build([entry('plain')], [install('plain')]);
    const result = await code(
      service.setPermission(ME, 'plain', {
        toolName: 'nope',
        permission: ToolPermission.NEVER,
        confirmDestructive: false,
      }),
    );
    expect(result).toBe(ConnectionErrorCode.TOOL_NOT_FOUND);
  });

  it('saves a rule for one tool with that tool\u2019s own risk', async () => {
    const { service, saved } = build([entry('plain')], [install('plain')]);
    await service.setPermission(ME, 'plain', {
      toolName: 'create',
      permission: ToolPermission.ALWAYS,
      confirmDestructive: false,
    });
    expect(saved[0]).toMatchObject({
      userId: ME,
      toolName: 'create',
      toolRisk: RiskLevel.WRITE,
      permission: ToolPermission.ALWAYS,
    });
  });

  it('never allows a tool that deletes to "always": deleting asks every time, confirmed or not (kg item 3)', async () => {
    const { service, saved } = build([entry('plain')], [install('plain')]);
    for (const confirmDestructive of [false, true]) {
      const body = {
        toolName: 'drop_table',
        permission: ToolPermission.ALWAYS,
        confirmDestructive,
      };
      expect(await code(service.setPermission(ME, 'plain', body))).toBe(
        ConnectionErrorCode.SCOPE_NOT_ALLOWED,
      );
    }
    expect(saved).toEqual([]);
  });

  it('lets a person block one tool that deletes', async () => {
    const { service, saved } = build([entry('plain')], [install('plain')]);
    await service.setPermission(ME, 'plain', {
      toolName: 'drop_table',
      permission: ToolPermission.NEVER,
      confirmDestructive: false,
    });
    expect(saved[0]).toMatchObject({ toolName: 'drop_table', permission: ToolPermission.NEVER });
  });

  it('never allows a whole group of deleting tools at once', async () => {
    const { service, saved } = build([entry('plain')], [install('plain')]);
    const result = await code(
      service.setPermission(ME, 'plain', {
        risk: RiskLevel.DESTRUCTIVE,
        permission: ToolPermission.ALWAYS,
        confirmDestructive: true,
      }),
    );
    expect(result).toBe(ConnectionErrorCode.SCOPE_NOT_ALLOWED);
    expect(saved).toEqual([]);
  });

  it('lets a person block a group of tools', async () => {
    const { service, saved } = build([entry('plain')], [install('plain')]);
    await service.setPermission(ME, 'plain', {
      risk: RiskLevel.DESTRUCTIVE,
      permission: ToolPermission.NEVER,
      confirmDestructive: false,
    });
    expect(saved[0]).toMatchObject({ risk: RiskLevel.DESTRUCTIVE, toolName: null });
  });
});

describe('PlatformConnectionsService.disconnect and refreshTools', () => {
  it('asks the provider to revoke, then deletes the connection', async () => {
    const { service, calls } = build([entry('plain')], [install('plain')]);
    await service.disconnect(ME, 'plain');
    expect(calls).toEqual(['revoke', 'delete']);
  });

  it('404s and revokes nothing for another user\u2019s connection', async () => {
    const { service, tokens, repository } = build(
      [entry('plain')],
      [{ ...install('plain'), owner: OTHER }],
    );
    expect(await code(service.disconnect(ME, 'plain'))).toBe(ConnectionErrorCode.NOT_FOUND);
    expect(tokens.revokeAtProvider).not.toHaveBeenCalled();
    expect(repository.deleteInstall).not.toHaveBeenCalled();
  });

  it('refreshes tools only for the caller\u2019s own install', async () => {
    const { service, refresh } = build([entry('plain')], [install('plain')]);
    await service.refreshTools(ME, 'plain');
    expect(refresh).toHaveBeenCalledWith(ME, 'install-plain');
    expect(await code(service.refreshTools(OTHER, 'plain'))).toBe(ConnectionErrorCode.NOT_FOUND);
  });
});
