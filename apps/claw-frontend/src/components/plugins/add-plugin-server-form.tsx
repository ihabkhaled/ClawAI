import { KeyRound, Loader2, LogIn } from 'lucide-react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  PLUGIN_SERVER_NAME_MAX_LENGTH,
  PLUGIN_SERVER_URL_MAX_LENGTH,
} from '@/constants/plugin-servers.constants';
import { AlertVariant } from '@/enums/alert-variant.enum';
import type { AddPluginServerFormProps } from '@/types/plugin-servers.types';

import { PluginServerKeyFields } from './plugin-server-key-fields';
import { PluginServerOAuthFields } from './plugin-server-oauth-fields';

/** The first step: name, https address, how access is given, and the risk consent. */
export function AddPluginServerForm({
  state,
  onCancel,
  t,
}: AddPluginServerFormProps): React.ReactElement {
  const { values, setValue } = state;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        state.submit();
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="plugin-server-name" className="text-sm font-medium">
          {t('pluginsServers.form.nameLabel')}
        </label>
        <Input
          id="plugin-server-name"
          value={values.name}
          maxLength={PLUGIN_SERVER_NAME_MAX_LENGTH}
          placeholder={t('pluginsServers.form.namePlaceholder')}
          onChange={(event) => {
            setValue('name', event.target.value);
          }}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="plugin-server-url" className="text-sm font-medium">
          {t('pluginsServers.form.urlLabel')}
        </label>
        <Input
          id="plugin-server-url"
          type="url"
          dir="ltr"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={values.url}
          maxLength={PLUGIN_SERVER_URL_MAX_LENGTH}
          placeholder="https://mcp.example.com/mcp"
          aria-describedby="plugin-server-url-help"
          onChange={(event) => {
            setValue('url', event.target.value);
          }}
        />
        <p id="plugin-server-url-help" className="text-muted-foreground text-xs">
          {t('pluginsServers.form.urlHelp')}
        </p>
      </div>

      <div role="group" aria-label={t('pluginsOAuth.form.methodLabel')} className="space-y-1.5">
        <p className="text-sm font-medium">{t('pluginsOAuth.form.methodLabel')}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant={values.signInWithOAuth ? 'outline' : 'default'}
            aria-pressed={!values.signInWithOAuth}
            onClick={() => {
              setValue('signInWithOAuth', false);
            }}
          >
            <KeyRound className="me-2 h-4 w-4" aria-hidden="true" />
            {t('pluginsOAuth.form.methodKey')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={values.signInWithOAuth ? 'default' : 'outline'}
            aria-pressed={values.signInWithOAuth}
            onClick={() => {
              setValue('signInWithOAuth', true);
            }}
          >
            <LogIn className="me-2 h-4 w-4" aria-hidden="true" />
            {t('pluginsOAuth.form.methodOAuth')}
          </Button>
        </div>
      </div>

      {values.signInWithOAuth ? (
        <PluginServerOAuthFields values={values} setValue={setValue} t={t} />
      ) : (
        <PluginServerKeyFields values={values} setValue={setValue} t={t} />
      )}

      <div className="bg-muted/50 flex items-start gap-3 rounded-lg p-3">
        <Checkbox
          id="plugin-server-consent"
          checked={values.acknowledged}
          onCheckedChange={(checked) => {
            setValue('acknowledged', checked === true);
          }}
        />
        <label htmlFor="plugin-server-consent" className="text-sm leading-snug">
          <span className="block font-medium">{t('pluginsServers.form.consentLabel')}</span>
          <span className="text-muted-foreground mt-1 block text-xs">
            {t('pluginsServers.form.consentBody')}
          </span>
        </label>
      </div>

      {state.errorMessage === null ? null : (
        <Alert variant={AlertVariant.Error} description={state.errorMessage} />
      )}

      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('pluginsServers.form.cancel')}
        </Button>
        <Button type="submit" disabled={!state.canSubmit}>
          {state.isSubmitting ? (
            <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          {state.isSubmitting
            ? t('pluginsServers.form.submitting')
            : t(values.signInWithOAuth ? 'pluginsOAuth.form.submit' : 'pluginsServers.form.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
