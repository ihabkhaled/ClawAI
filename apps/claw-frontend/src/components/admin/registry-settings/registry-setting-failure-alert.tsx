import type { ReactElement } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { AlertVariant } from '@/enums/alert-variant.enum';
import { RegistrySettingFailure } from '@/enums/registry-setting.enum';
import type { RegistrySettingFailureAlertProps } from '@/types/registry-settings-ui.types';
import { registryFailureText } from '@/utilities/registry-settings-display.utility';

/** Why a save or reset was refused. A conflict offers the one way forward: reload the list. */
export function RegistrySettingFailureAlert({
  failure,
  onReload,
  t,
}: RegistrySettingFailureAlertProps): ReactElement {
  return (
    <Alert
      variant={AlertVariant.Error}
      description={registryFailureText(failure, t)}
      action={
        failure.kind === RegistrySettingFailure.Conflict ? (
          <Button size="sm" variant="outline" onClick={onReload}>
            {t('registrySettings.failure.reload')}
          </Button>
        ) : undefined
      }
    />
  );
}
