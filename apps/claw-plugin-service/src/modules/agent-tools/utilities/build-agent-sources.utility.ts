import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { ServerState } from '../../../common/enums/server-status.enum';
import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';
import { NATIVE_TOOL_PREFIX } from '../../catalog/constants/catalog.constants';
import { parsePluginManifest } from '../../catalog/utilities/parse-plugin-manifest.utility';
import type { ServerRecord } from '../../mcp-servers/types/mcp-server.types';
import { offerableTools } from '../../platform-connections/utilities/offerable-tools.utility';
import { cleanModelText } from '../../own-servers-chat/utilities/clean-model-text.utility';
import { isBreakerOpen } from '../../own-servers-chat/utilities/is-breaker-open.utility';
import {
  AGENT_TOOL_LOCAL_NAME_PATTERN,
  AGENT_TOOL_NATIVE_NAME_MAX,
} from '../constants/agent-tools.constants';
import type { AgentToolsSettings } from '../../runtime-settings/types/runtime-settings.types';
import {
  type AgentInstallRecord,
  AgentSourceKind,
  AgentSourceState,
  type AgentSourceView,
  type AgentToolInput,
  type AgentToolView,
} from '../types/agent-tools.types';

/** One tool as the agent gets it, or null when its name, schema or length cannot be offered. */
function toTool(
  slug: string,
  tool: AgentToolInput,
  connected: boolean,
  limits: AgentToolsSettings,
): AgentToolView | null {
  const nativeName = `${NATIVE_TOOL_PREFIX}_${slug}_${tool.name}`;
  if (
    !AGENT_TOOL_LOCAL_NAME_PATTERN.test(tool.name) ||
    nativeName.length > AGENT_TOOL_NATIVE_NAME_MAX ||
    !isPlainRecord(tool.inputSchema)
  ) {
    return null;
  }
  return {
    name: tool.name,
    nativeName,
    title: cleanModelText(tool.title, limits.labelMaxChars),
    description: cleanModelText(tool.description, limits.descriptionMaxChars),
    inputSchema: tool.inputSchema,
    riskLevel: tool.riskLevel,
    connected,
  };
}

function withdrawn(install: AgentInstallRecord): boolean {
  return (
    install.catalogStatus === CatalogStatus.DRAFT ||
    install.catalogStatus === CatalogStatus.HIDDEN ||
    !install.globallyEnabled
  );
}

/** An installed catalog plugin. Null when its stored manifest no longer parses (the install is not offered). */
export function buildPluginSource(
  install: AgentInstallRecord,
  limits: AgentToolsSettings,
): AgentSourceView | null {
  const parsed = parsePluginManifest(install.manifest);
  if (!parsed.ok) return null;
  const { manifest } = parsed;
  const name = cleanModelText(manifest.translations.en.name, limits.labelMaxChars);
  let state = AgentSourceState.READY;
  if (withdrawn(install)) state = AgentSourceState.UNAVAILABLE;
  else if (!install.enabled) state = AgentSourceState.DISABLED;
  else if (manifest.auth.kind !== AuthKind.NONE && !install.hasCredential) {
    state = AgentSourceState.NOT_CONNECTED;
  }
  const tools =
    state === AgentSourceState.UNAVAILABLE || state === AgentSourceState.DISABLED
      ? []
      : offerableTools({
          manifest,
          installTools: install.installTools,
          permissions: install.permissions,
          disabledTools: install.disabledTools,
        })
          .map((tool) => toTool(install.slug, tool, state === AgentSourceState.READY, limits))
          .filter((tool): tool is AgentToolView => tool !== null);
  return {
    kind: AgentSourceKind.PLUGIN,
    id: install.installId,
    slug: install.slug,
    name,
    state,
    connected: state === AgentSourceState.READY,
    tools,
  };
}

/** One of the caller's own MCP servers. Tools are the owner-approved snapshot; nothing here contacts the server. */
export function buildServerSource(
  server: ServerRecord,
  now: number,
  limits: AgentToolsSettings,
): AgentSourceView {
  let state = AgentSourceState.READY;
  if (server.status === ServerState.NEEDS_REVIEW) state = AgentSourceState.NEEDS_REVIEW;
  else if (server.status === ServerState.UNREACHABLE || isBreakerOpen(server, now)) {
    state = AgentSourceState.UNAVAILABLE;
  } else if (server.status !== ServerState.APPROVED) state = AgentSourceState.DISABLED;
  else if (server.authKind !== AuthKind.NONE && server.credential === null) {
    state = AgentSourceState.NOT_CONNECTED;
  }
  const offered =
    state === AgentSourceState.READY || state === AgentSourceState.NOT_CONNECTED
      ? server.tools
          .filter((tool) => tool.enabled)
          .map((tool) =>
            toTool(
              server.slug,
              {
                name: tool.localName,
                title: tool.localName,
                description: tool.description,
                inputSchema: tool.inputSchema,
                riskLevel: tool.riskLevel,
              },
              state === AgentSourceState.READY,
              limits,
            ),
          )
          .filter((tool): tool is AgentToolView => tool !== null)
      : [];
  return {
    kind: AgentSourceKind.SERVER,
    id: server.id,
    slug: server.slug,
    name: cleanModelText(server.name, limits.labelMaxChars),
    state,
    connected: state === AgentSourceState.READY,
    tools: offered,
  };
}
