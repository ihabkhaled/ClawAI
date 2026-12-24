import { Logger, NotFoundException } from '@nestjs/common';

import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { CatalogStatus } from '../../../../common/enums/catalog-status.enum';
import { InstallStatus } from '../../../../common/enums/install-status.enum';
import { InvokeErrorCode } from '../../../../common/enums/invoke-error-code.enum';
import { McpTransport } from '../../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../../common/enums/runtime-kind.enum';
import { ToolPermission } from '../../../../common/enums/tool-permission.enum';
import { INSTALL, MCP_REMOTE_INPUT, USER } from '../../__tests__/runtime-fixtures';
import { type InstallTargetRecord } from '../../types/target-record.types';
import { InvokeTargetManager } from '../invoke-target.manager';

const TOOL = {
  title: 'Search',
  description: 'Search.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  scopes: [],
};

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    ...MCP_REMOTE_INPUT,
    runtime: {
      kind: RuntimeKind.MCP_REMOTE,
      server: {
        url: 'https://mcp.vendor.example.com/mcp',
        transport: McpTransport.STREAMABLE_HTTP,
      },
    },
    auth: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' },
    tools: [
      { ...TOOL, name: 'search', riskLevel: RiskLevel.READ },
      { ...TOOL, name: 'create_issue', riskLevel: RiskLevel.WRITE },
      { ...TOOL, name: 'delete_repo', riskLevel: RiskLevel.DESTRUCTIVE },
    ],
    ...overrides,
  };
}

function record(overrides: Partial<InstallTargetRecord> = {}): InstallTargetRecord {
  return {
    installId: INSTALL,
    pluginId: 'plugin-1',
    status: InstallStatus.ENABLED,
    settings: {},
    slug: 'vendor-mcp',
    catalogStatus: CatalogStatus.PUBLISHED,
    globallyEnabled: true,
    runtimeKind: RuntimeKind.MCP_REMOTE,
    manifest: manifest(),
    disabledTools: [],
    credential: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization', ciphertext: 'sealed' },
    consents: [],
    ...overrides,
  };
}

function build(install: InstallTargetRecord | null) {
  const repository = { findInstall: vi.fn().mockResolvedValue(install), findServer: vi.fn() };
  return { manager: new InvokeTargetManager(repository as never), repository };
}

const call = (toolName: string) => ({ installId: INSTALL, toolName }) as never;

describe('InvokeTargetManager: per-tool permissions and connected accounts', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses a tool the user set to never allow, and says so with its own code', async () => {
    const { manager } = build(
      record({
        permissions: [{ toolName: 'create_issue', risk: null, permission: ToolPermission.NEVER }],
      }),
    );

    const { blocked } = await manager.resolve(USER, call('create_issue'));

    expect(blocked).toBe(InvokeErrorCode.PERMISSION_NEVER);
  });

  it('refuses every tool of a risk class set to never allow, and leaves other classes alone', async () => {
    const { manager } = build(
      record({
        permissions: [{ toolName: null, risk: RiskLevel.WRITE, permission: ToolPermission.NEVER }],
      }),
    );

    expect((await manager.resolve(USER, call('create_issue'))).blocked).toBe(
      InvokeErrorCode.PERMISSION_NEVER,
    );
    expect((await manager.resolve(USER, call('search'))).blocked).toBeNull();
  });

  it('lets one tool rule override a never on its class', async () => {
    const { manager } = build(
      record({
        permissions: [
          { toolName: null, risk: RiskLevel.WRITE, permission: ToolPermission.NEVER },
          { toolName: 'create_issue', risk: null, permission: ToolPermission.ASK },
        ],
      }),
    );

    expect((await manager.resolve(USER, call('create_issue'))).blocked).toBeNull();
  });

  it('treats a stored always as a standing grant for READ and WRITE, never for DESTRUCTIVE', async () => {
    const { manager } = build(
      record({
        permissions: [
          { toolName: null, risk: RiskLevel.READ, permission: ToolPermission.ALWAYS },
          { toolName: 'create_issue', risk: null, permission: ToolPermission.ALWAYS },
          { toolName: 'delete_repo', risk: null, permission: ToolPermission.ALWAYS },
        ],
      }),
    );

    expect((await manager.resolve(USER, call('search'))).target.consentGranted).toBe(true);
    expect((await manager.resolve(USER, call('create_issue'))).target.consentGranted).toBe(true);
    expect((await manager.resolve(USER, call('delete_repo'))).target.consentGranted).toBe(false);
  });

  it('marks a platform that needs a sign-in as a connected account, and a keyless one as public', async () => {
    const connected = build(record());
    const keyless = build(
      record({ manifest: manifest({ auth: { kind: AuthKind.NONE } }), credential: null }),
    );

    expect((await connected.manager.resolve(USER, call('search'))).target.accountConnected).toBe(
      true,
    );
    expect((await keyless.manager.resolve(USER, call('search'))).target.accountConnected).toBe(
      false,
    );
  });

  it('marks a signed-in own server as a connected account, and a keyless one as public', async () => {
    const own = (authKind: AuthKind) => ({
      serverId: 'server-1',
      ownerUserId: USER,
      slug: 'mcpabc',
      url: 'https://mcp.example.com/mcp',
      authKind,
      status: 'APPROVED',
      failureCount: 0,
      breakerOpenedAt: null,
      tool: {
        name: 'list_items',
        localName: 'list_items',
        description: 'x',
        inputSchema: { type: 'object' },
        riskLevel: RiskLevel.READ,
        enabled: true,
        consentGranted: false,
      },
    });
    const resolve = async (authKind: AuthKind) => {
      const repository = {
        findInstall: vi.fn().mockResolvedValue(null),
        findServer: vi.fn().mockResolvedValue(own(authKind)),
      };
      return new InvokeTargetManager(repository as never).resolve(USER, {
        serverId: 'server-1',
        toolName: 'list_items',
      } as never);
    };

    expect((await resolve(AuthKind.BEARER_TOKEN)).target.accountConnected).toBe(true);
    expect((await resolve(AuthKind.NONE)).target.accountConnected).toBe(false);
  });

  it('answers 404 for another user install, so a stranger learns nothing', async () => {
    const { manager, repository } = build(null);
    repository.findServer.mockResolvedValue(null);

    await expect(manager.resolve('someone-else', call('search'))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repository.findInstall).toHaveBeenCalledWith('someone-else', INSTALL);
  });

  describe('a platform that lists its tools after sign-in', () => {
    const placeholderManifest = manifest({
      tools: [{ ...TOOL, name: 'placeholder', riskLevel: RiskLevel.WRITE }],
    });
    const listed = {
      name: 'list_pages',
      localName: 'list_pages',
      title: 'list_pages',
      description: 'List pages.',
      inputSchema: { type: 'object', properties: {} },
      riskLevel: RiskLevel.WRITE,
    };

    it('uses this user own tool list, with the risk it was stored with', async () => {
      const { manager } = build(
        record({
          manifest: placeholderManifest,
          disabledTools: ['placeholder'],
          installTools: [listed],
        }),
      );

      const { target, blocked } = await manager.resolve(USER, call('list_pages'));

      expect(blocked).toBeNull();
      expect(target).toMatchObject({ toolName: 'list_pages', riskLevel: RiskLevel.WRITE });
    });

    it('carries the vendor own name of a listed tool, so the wire gets it and the user sees the local one', async () => {
      const { manager } = build(
        record({
          manifest: placeholderManifest,
          disabledTools: ['placeholder'],
          installTools: [
            { ...listed, name: 'getJiraIssue', localName: 'getjiraissue', title: 'getjiraissue' },
          ],
        }),
      );

      const { target } = await manager.resolve(USER, call('getjiraissue'));

      expect(target).toMatchObject({ toolName: 'getjiraissue', remoteName: 'getJiraIssue' });
    });

    it('never runs the stand-in tool, and has no tool before the user signed in', async () => {
      const { manager } = build(
        record({ manifest: placeholderManifest, disabledTools: ['placeholder'], installTools: [] }),
      );

      await expect(manager.resolve(USER, call('placeholder'))).rejects.toMatchObject({
        response: { errorCode: InvokeErrorCode.TOOL_NOT_FOUND },
      });
      await expect(manager.resolve(USER, call('list_pages'))).rejects.toMatchObject({
        response: { errorCode: InvokeErrorCode.TOOL_NOT_FOUND },
      });
    });

    it('still honours a never on a listed tool', async () => {
      const { manager } = build(
        record({
          manifest: placeholderManifest,
          disabledTools: ['placeholder'],
          installTools: [listed],
          permissions: [{ toolName: 'list_pages', risk: null, permission: ToolPermission.NEVER }],
        }),
      );

      expect((await manager.resolve(USER, call('list_pages'))).blocked).toBe(
        InvokeErrorCode.PERMISSION_NEVER,
      );
    });
  });
});
