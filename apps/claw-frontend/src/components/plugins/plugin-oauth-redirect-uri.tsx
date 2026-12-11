import { Input } from '@/components/ui/input';
import type { PluginOAuthRedirectUriProps } from '@/types/plugin-oauth.types';
import { oauthRedirectUri } from '@/utilities/plugin-oauth.utility';

/** The address to register with the provider. Only shown inside dialogs, so `window` exists. */
export function PluginOAuthRedirectUri({ t }: PluginOAuthRedirectUriProps): React.ReactElement {
  return (
    <div className="space-y-1.5">
      <label htmlFor="plugin-oauth-redirect" className="text-xs font-medium">
        {t('pluginsOAuth.form.redirectLabel')}
      </label>
      <Input
        id="plugin-oauth-redirect"
        readOnly
        dir="ltr"
        value={oauthRedirectUri(window.location.host)}
        aria-describedby="plugin-oauth-redirect-help"
        onFocus={(event) => {
          event.target.select();
        }}
      />
      <p id="plugin-oauth-redirect-help" className="text-muted-foreground text-xs">
        {t('pluginsOAuth.form.redirectHelp')}
      </p>
    </div>
  );
}
