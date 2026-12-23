import { Button } from '@/components/ui/button';
import { PLUGIN_PERMISSION_LABEL_KEYS } from '@/constants/plugin-connections.constants';
import type { PluginPermissionPickerProps } from '@/types/plugin-connections.types';

/**
 * Ask, Always or Never for one tool. Three buttons in one group, the chosen one pressed; Tab
 * moves between them and Space or Enter picks, so it works with the keyboard and a screen reader.
 */
export function PluginPermissionPicker({
  label,
  value,
  options,
  disabled,
  onChange,
  t,
}: PluginPermissionPickerProps): React.ReactElement {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((option) => (
        <Button
          key={option}
          type="button"
          size="sm"
          variant={value === option ? 'default' : 'outline'}
          aria-pressed={value === option}
          disabled={disabled}
          onClick={() => {
            if (value !== option) {
              onChange(option);
            }
          }}
        >
          {t(PLUGIN_PERMISSION_LABEL_KEYS[option])}
        </Button>
      ))}
    </div>
  );
}
