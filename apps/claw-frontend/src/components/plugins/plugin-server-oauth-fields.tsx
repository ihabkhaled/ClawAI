import { Input } from '@/components/ui/input';
import {
  PLUGIN_OAUTH_CLIENT_ID_MAX_LENGTH,
  PLUGIN_OAUTH_SCOPES_MAX_LENGTH,
  PLUGIN_OAUTH_URL_MAX_LENGTH,
} from '@/constants/plugin-oauth.constants';
import type { PluginServerAccessFieldsProps } from '@/types/plugin-servers.types';

import { PluginOAuthRedirectUri } from './plugin-oauth-redirect-uri';

/** The public (PKCE) client the user registered with the provider, and the address to register. */
export function PluginServerOAuthFields({
  values,
  setValue,
  t,
}: PluginServerAccessFieldsProps): React.ReactElement {
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <p className="text-muted-foreground text-xs">{t('pluginsOAuth.form.help')}</p>
      <PluginOAuthRedirectUri t={t} />
      <div className="space-y-1.5">
        <label htmlFor="plugin-server-authorize-url" className="text-xs font-medium">
          {t('pluginsOAuth.form.authorizeUrl')}
        </label>
        <Input
          id="plugin-server-authorize-url"
          type="url"
          dir="ltr"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://"
          value={values.authorizeUrl}
          maxLength={PLUGIN_OAUTH_URL_MAX_LENGTH}
          onChange={(event) => {
            setValue('authorizeUrl', event.target.value);
          }}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="plugin-server-token-url" className="text-xs font-medium">
          {t('pluginsOAuth.form.tokenUrl')}
        </label>
        <Input
          id="plugin-server-token-url"
          type="url"
          dir="ltr"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://"
          value={values.tokenUrl}
          maxLength={PLUGIN_OAUTH_URL_MAX_LENGTH}
          onChange={(event) => {
            setValue('tokenUrl', event.target.value);
          }}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="plugin-server-client-id" className="text-xs font-medium">
          {t('pluginsOAuth.form.clientId')}
        </label>
        <Input
          id="plugin-server-client-id"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          value={values.clientId}
          maxLength={PLUGIN_OAUTH_CLIENT_ID_MAX_LENGTH}
          onChange={(event) => {
            setValue('clientId', event.target.value);
          }}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="plugin-server-scopes" className="text-xs font-medium">
          {t('pluginsOAuth.form.scopes')}
        </label>
        <Input
          id="plugin-server-scopes"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          value={values.scopes}
          maxLength={PLUGIN_OAUTH_SCOPES_MAX_LENGTH}
          aria-describedby="plugin-server-scopes-help"
          onChange={(event) => {
            setValue('scopes', event.target.value);
          }}
        />
        <p id="plugin-server-scopes-help" className="text-muted-foreground text-xs">
          {t('pluginsOAuth.form.scopesHelp')}
        </p>
      </div>
    </div>
  );
}
