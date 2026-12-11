import { PluginOAuthTargetKind } from '@/enums/plugin-oauth-target-kind.enum';
import { usePluginInstallPanel } from '@/hooks/plugins/use-plugin-install-panel';
import type { PluginInstallPanelProps } from '@/types/plugin-installs.types';
import { needsInstallSignIn } from '@/utilities/plugin-installs.utility';

import { PluginInstallButton } from './plugin-install-button';
import { PluginInstallDialog } from './plugin-install-dialog';
import { PluginOAuthSignInButton } from './plugin-oauth-sign-in-button';

/** The install control on the detail page: the button (or the install's state) and the review dialog. */
export function PluginInstallPanel({ plugin }: PluginInstallPanelProps): React.ReactElement {
  const panel = usePluginInstallPanel(plugin);
  return (
    <>
      <PluginInstallButton
        gate={panel.gate}
        install={panel.install}
        limit={panel.limit}
        onOpen={panel.openDialog}
        t={panel.t}
      />
      {panel.install !== undefined && needsInstallSignIn(panel.install) ? (
        <PluginOAuthSignInButton
          target={{ kind: PluginOAuthTargetKind.Install, id: panel.install.id }}
          name={panel.install.name}
          t={panel.t}
        />
      ) : null}
      <PluginInstallDialog plugin={plugin} panel={panel} />
    </>
  );
}
