import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { type PermissionRule } from '../types/platform-connections.types';

/**
 * What the user set for one tool: the rule for that tool wins, then the rule for its risk class, else
 * ASK. A rule for another tool or risk never matches. DESTRUCTIVE is never ALWAYS, whether by a risk-wide rule or a
 * rule for the tool itself (an older build could store one): deleting asks every time.
 */
export function effectivePermission(
  rules: readonly PermissionRule[] | undefined,
  toolName: string,
  risk: RiskLevel,
): ToolPermission {
  const list = rules ?? [];
  const found =
    list.find((rule) => rule.toolName === toolName) ??
    list.find((rule) => rule.toolName === null && rule.risk === risk);
  if (found === undefined) return ToolPermission.ASK;
  return found.permission === ToolPermission.ALWAYS && risk === RiskLevel.DESTRUCTIVE
    ? ToolPermission.ASK
    : found.permission;
}
