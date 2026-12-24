import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { McpTransport } from '../../../common/enums/mcp-transport.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { MCP_REMOTE_INPUT } from '../../runtime/__tests__/runtime-fixtures';
import { type AgentInstallRecord } from '../types/agent-tools.types';
import { buildPluginSource as buildSource } from '../utilities/build-agent-sources.utility';
import { AGENT_TOOLS_LIMITS } from './agent-tools-limits.fixture';

const buildPluginSource = (record: AgentInstallRecord): ReturnType<typeof buildSource> =>
  buildSource(record, AGENT_TOOLS_LIMITS);

const SCHEMA = { type: 'object', properties: {} };
const manifest = (name: string) => ({
  ...MCP_REMOTE_INPUT,
  runtime: {
    kind: RuntimeKind.MCP_REMOTE,
    server: { url: 'https://mcp.vendor.example.com/mcp', transport: McpTransport.STREAMABLE_HTTP },
  },
  auth: { kind: AuthKind.BEARER_TOKEN, headerName: 'Authorization' },
  tools: [
    {
      name,
      title: name,
      description: `${name}.`,
      inputSchema: SCHEMA,
      riskLevel: RiskLevel.WRITE,
      scopes: [],
    },
  ],
});
const listed = (name: string) => ({
  name,
  localName: name,
  title: name,
  description: `${name}.`,
  inputSchema: SCHEMA,
  riskLevel: RiskLevel.WRITE,
});

function install(overrides: Partial<AgentInstallRecord> = {}): AgentInstallRecord {
  return {
    installId: '3f2b8f0e-9d3c-4c52-8c52-5d8f1b3a9a99',
    enabled: true,
    slug: 'notion',
    catalogStatus: CatalogStatus.PUBLISHED,
    globallyEnabled: true,
    manifest: manifest('placeholder'),
    disabledTools: ['placeholder'],
    hasCredential: true,
    permissions: [],
    installTools: [],
    ...overrides,
  };
}

describe('buildPluginSource: a platform that lists its tools after sign-in', () => {
  it("offers the user's own listed tools instead of the placeholder", () => {
    const source = buildPluginSource(
      install({ installTools: [listed('list_pages'), listed('create_page')] }),
    );

    expect(source?.tools.map((tool) => tool.nativeName)).toEqual([
      'plugin_notion_list_pages',
      'plugin_notion_create_page',
    ]);
    expect(source?.connected).toBe(true);
  });

  it('offers no tool before the tools were listed', () => {
    expect(buildPluginSource(install())?.tools).toEqual([]);
  });

  it('drops a tool set to NEVER, listed or declared', () => {
    const fromListed = buildPluginSource(
      install({
        installTools: [listed('list_pages'), listed('create_page')],
        permissions: [{ toolName: 'create_page', risk: null, permission: ToolPermission.NEVER }],
      }),
    );
    const declared = buildPluginSource(
      install({
        manifest: manifest('send_message'),
        disabledTools: [],
        permissions: [{ toolName: 'send_message', risk: null, permission: ToolPermission.NEVER }],
      }),
    );

    expect(fromListed?.tools.map((tool) => tool.name)).toEqual(['list_pages']);
    expect(declared?.tools).toEqual([]);
  });

  it('still offers a manifest that declares real tools, unchanged', () => {
    const source = buildPluginSource(
      install({
        manifest: manifest('search'),
        disabledTools: [],
        installTools: [listed('ignored')],
      }),
    );

    expect(source?.tools.map((tool) => tool.name)).toEqual(['search']);
  });
});
