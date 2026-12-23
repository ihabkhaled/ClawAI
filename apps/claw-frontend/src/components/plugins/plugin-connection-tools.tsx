import { Switch } from '@/components/ui/switch';
import {
  PLUGIN_CONNECTION_BULK_LABEL_KEYS,
  PLUGIN_CONNECTION_BULK_RISKS,
} from '@/constants/plugin-connections.constants';
import { PluginToolPermission } from '@/enums/plugin-tool-permission.enum';
import type { PluginConnectionToolsProps } from '@/types/plugin-connections.types';
import { isRiskAlways, toolsOfRisk } from '@/utilities/plugin-connections.utility';

import { PluginConnectionToolRow } from './plugin-connection-tool-row';

/**
 * What ClawAI may do on a connected platform: the two switches ("all reads", "all changes") and
 * one row per tool. Deleting always asks, so it has no switch.
 */
export function PluginConnectionTools({
  tools,
  disabled,
  onChange,
  t,
}: PluginConnectionToolsProps): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-1">
        {PLUGIN_CONNECTION_BULK_RISKS.map((risk) => {
          const key = PLUGIN_CONNECTION_BULK_LABEL_KEYS[risk];
          const label = key === undefined ? '' : t(key);
          return (
            <div key={risk} className="flex items-center justify-between gap-3">
              <span className="text-sm">{label}</span>
              <Switch
                checked={isRiskAlways(tools, risk)}
                disabled={disabled || toolsOfRisk(tools, risk).length === 0}
                aria-label={label}
                onCheckedChange={(checked) => {
                  onChange({
                    risk,
                    permission: checked ? PluginToolPermission.Always : PluginToolPermission.Ask,
                  });
                }}
              />
            </div>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        {t('pluginConnect.connections.deleteAlwaysAsks')}
      </p>
      <ul className="divide-border divide-y">
        {tools.map((tool) => (
          <PluginConnectionToolRow
            key={tool.name}
            tool={tool}
            disabled={disabled}
            onChange={onChange}
            t={t}
          />
        ))}
      </ul>
    </div>
  );
}
