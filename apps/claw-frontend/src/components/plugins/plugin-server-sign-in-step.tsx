import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { PluginOAuthTargetKind } from '@/enums/plugin-oauth-target-kind.enum';
import type { PluginServerSignInStepProps } from '@/types/plugin-servers.types';

import { PluginOAuthSignInButton } from './plugin-oauth-sign-in-button';

/** The step after adding an OAuth server: sign in now, or later from the server's card. */
export function PluginServerSignInStep({
  server,
  onLater,
  t,
}: PluginServerSignInStepProps): React.ReactElement {
  return (
    <DialogFooter className="items-start gap-2 sm:items-start">
      <Button type="button" variant="outline" size="sm" onClick={onLater}>
        {t('pluginsOAuth.added.later')}
      </Button>
      <PluginOAuthSignInButton
        target={{ kind: PluginOAuthTargetKind.Server, id: server.id }}
        name={server.name}
        t={t}
      />
    </DialogFooter>
  );
}
