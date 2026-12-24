import {
  PLUGIN_PERMISSIONS_ALL,
  PLUGIN_PERMISSIONS_DESTRUCTIVE,
} from '@/constants/plugin-connections.constants';
import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import type { PluginConnectionToolRowProps } from '@/types/plugin-connections.types';

import { PluginPermissionPicker } from './plugin-permission-picker';
import { PluginRiskBadge } from './plugin-risk-badge';

/** One tool of a connected platform: what it is called, how risky it is, and the three answers. */
export function PluginConnectionToolRow({
  tool,
  disabled,
  onChange,
  t,
}: PluginConnectionToolRowProps): React.ReactElement {
  // Always stacked: the card is narrow at every window width (it is one column of a grid), so a side-by-side row
  // squeezed the three answers into a vertical stack.
  return (
    <li className="flex min-w-0 flex-col gap-2 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium break-words">{tool.title}</span>
        <PluginRiskBadge risk={tool.risk} t={t} />
      </div>
      <PluginPermissionPicker
        label={t('pluginConnect.connections.toolPermission', { value: tool.title })}
        value={tool.permission}
        options={
          tool.risk === PluginRiskLevel.Destructive
            ? PLUGIN_PERMISSIONS_DESTRUCTIVE
            : PLUGIN_PERMISSIONS_ALL
        }
        disabled={disabled}
        onChange={(permission) => {
          onChange({ toolName: tool.name, permission });
        }}
        t={t}
      />
    </li>
  );
}
