import { AuthKind } from '../../../../common/enums/auth-kind.enum';
import { CatalogStatus } from '../../../../common/enums/catalog-status.enum';
import { InstallStatus } from '../../../../common/enums/install-status.enum';
import { McpTransport } from '../../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../../common/enums/runtime-kind.enum';
import { ToolPermission } from '../../../../common/enums/tool-permission.enum';
import { INSTALL, MCP_REMOTE_INPUT, USER } from '../../__tests__/runtime-fixtures';
import { type InstallTargetRecord } from '../../types/target-record.types';
import { PluginResolveService } from '../plugin-resolve.service';

const SCHEMA = { type: 'object', properties: {} };
const PLACEHOLDER_MANIFEST = {
  ...MCP_REMOTE_INPUT,
  runtime: {
    kind: RuntimeKind.MCP_REMOTE,
    server: { url: 'https://mcp.vendor.example.com/mcp', transport: McpTransport.STREAMABLE_HTTP },
  },
  auth: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' },
  tools: [
    {
      name: 'placeholder',
      title: 'Placeholder',
      description: 'Stand-in.',
      inputSchema: SCHEMA,
      riskLevel: RiskLevel.WRITE,
      scopes: [],
    },
  ],
};
const listed = (name: string, riskLevel = RiskLevel.WRITE) => ({
  name,
  localName: name,
  title: name,
  description: `${name}.`,
  inputSchema: SCHEMA,
  riskLevel,
});

function install(overrides: Partial<InstallTargetRecord> = {}): InstallTargetRecord {
  return {
    installId: INSTALL,
    pluginId: 'plugin-1',
    status: InstallStatus.ENABLED,
    settings: {},
    slug: 'notion',
    catalogStatus: CatalogStatus.PUBLISHED,
    globallyEnabled: true,
    runtimeKind: RuntimeKind.MCP_REMOTE,
    manifest: PLACEHOLDER_MANIFEST,
    disabledTools: ['placeholder'],
    credential: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization', ciphertext: 'sealed' },
    consents: [],
    installTools: [],
    permissions: [],
    ...overrides,
  };
}

function build(
  records: Array<InstallTargetRecord | null>,
  installTools?: { refresh: ReturnType<typeof vi.fn> },
) {
  const queue = [...records];
  const targets = {
    findInstall: vi
      .fn()
      .mockImplementation(async () => (queue.length > 1 ? queue.shift() : queue[0])),
  };
  const service = new PluginResolveService(
    targets as never,
    { assertAllowed: vi.fn().mockResolvedValue(undefined) } as never,
    { loadLoopLimits: vi.fn().mockResolvedValue({ maxRounds: 5, maxCallsPerTurn: 6 }) } as never,
    { offer: vi.fn().mockResolvedValue({ tools: [], lines: [], notices: [] }) } as never,
    installTools as never,
  );
  return { service, targets };
}

const body = { userId: USER, surface: 'chat', refs: [{ installId: INSTALL }] };

describe('PluginResolveService: a platform that lists its tools after sign-in', () => {
  it('offers the user own listed tools, not the placeholder', async () => {
    const { service } = build([
      install({ installTools: [listed('list_pages'), listed('create_page')] }),
    ]);

    const out = await service.resolve(body);

    expect(out.tools.map((tool) => tool.nativeName)).toEqual([
      'plugin_notion_list_pages',
      'plugin_notion_create_page',
    ]);
    expect(out.tools.map((tool) => tool.toolName)).not.toContain('placeholder');
  });

  it('drops a tool the user set to NEVER and offers the rest', async () => {
    const { service } = build([
      install({
        installTools: [listed('list_pages'), listed('delete_page', RiskLevel.DESTRUCTIVE)],
        permissions: [{ toolName: 'delete_page', risk: null, permission: ToolPermission.NEVER }],
      }),
    ]);

    const out = await service.resolve(body);

    expect(out.tools.map((tool) => tool.toolName)).toEqual(['list_pages']);
  });

  it('a chip that names a NEVER tool still gets nothing', async () => {
    const { service } = build([
      install({
        installTools: [listed('delete_page', RiskLevel.DESTRUCTIVE)],
        permissions: [{ toolName: 'delete_page', risk: null, permission: ToolPermission.NEVER }],
      }),
    ]);

    const out = await service.resolve({
      ...body,
      refs: [{ installId: INSTALL, toolName: 'delete_page' }],
    });

    expect(out.tools).toEqual([]);
    expect(out.notices).toEqual([{ code: 'PLUGIN_NO_TOOLS' }]);
  });

  it('lists the tools once when none are stored yet, then offers them in the same turn', async () => {
    const refresh = vi.fn().mockResolvedValue({ kind: 'STORED' });
    const { service, targets } = build(
      [install(), install({ installTools: [listed('list_pages')] })],
      { refresh },
    );

    const out = await service.resolve(body);

    expect(refresh).toHaveBeenCalledWith(USER, INSTALL, expect.any(AbortSignal));
    expect(targets.findInstall).toHaveBeenCalledTimes(2);
    expect(out.tools.map((tool) => tool.toolName)).toEqual(['list_pages']);
  });

  it('a failed listing leaves the turn without those tools and does not retry at once', async () => {
    const refresh = vi.fn().mockRejectedValue(new Error('platform down'));
    const { service } = build([install()], { refresh });

    const first = await service.resolve(body);
    const second = await service.resolve(body);

    expect(first.tools).toEqual([]);
    expect(first.notices).toEqual([{ code: 'PLUGIN_NO_TOOLS' }]);
    expect(second.tools).toEqual([]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("another user's install is never listed or offered", async () => {
    const refresh = vi.fn();
    const { service, targets } = build([null], { refresh });

    const out = await service.resolve({ ...body, userId: 'someone-else' });

    expect(targets.findInstall).toHaveBeenCalledWith('someone-else', INSTALL);
    expect(refresh).not.toHaveBeenCalled();
    expect(out.tools).toEqual([]);
  });

  it('does not list tools for an install that already has them or whose manifest has real tools', async () => {
    const refresh = vi.fn();
    const { service } = build([install({ installTools: [listed('list_pages')] })], { refresh });

    await service.resolve(body);

    expect(refresh).not.toHaveBeenCalled();
  });
});
