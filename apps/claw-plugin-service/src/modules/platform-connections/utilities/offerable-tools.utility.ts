import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';
import { CURATED_PLACEHOLDER_TOOL } from '../../admin-curation/constants/curation.constants';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { type InstallToolRecord } from '../../runtime/types/target-record.types';
import { type OfferableTool, type PermissionRule } from '../types/platform-connections.types';
import { effectivePermission } from './effective-permission.utility';

/**
 * The tools of one install that may be offered to a model: the manifest's own tools, or, when the entry
 * lists its tools only after sign-in (the manifest holds just the placeholder), this user's own listed tools.
 * The placeholder is never offered. A tool the admin switched off, or the user set to NEVER, is dropped, so a
 * caller that names it directly still has nothing to call here (invoke refuses it again on its own).
 */
export function offerableTools(input: {
  manifest: PluginManifest;
  installTools: readonly InstallToolRecord[] | undefined;
  permissions: readonly PermissionRule[] | undefined;
  disabledTools: readonly string[];
}): OfferableTool[] {
  const declared: OfferableTool[] = input.manifest.tools
    .filter((tool) => tool.name !== CURATED_PLACEHOLDER_TOOL)
    .map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      riskLevel: tool.riskLevel,
    }));
  const listed: OfferableTool[] = (input.installTools ?? [])
    .filter((tool) => isPlainRecord(tool.inputSchema))
    .map((tool) => ({
      name: tool.localName,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema as Record<string, unknown>,
      riskLevel: tool.riskLevel,
    }));
  const source = declared.length > 0 ? declared : listed;
  return source
    .filter((tool) => !input.disabledTools.includes(tool.name))
    .filter(
      (tool) =>
        effectivePermission(
          input.permissions as PermissionRule[] | undefined,
          tool.name,
          tool.riskLevel,
        ) !== ToolPermission.NEVER,
    );
}
