'use client';

import { AdminPluginFieldError } from '@/components/admin/plugins/admin-plugin-field-error';
import { AdminCurationSelect } from '@/components/admin/plugins/curation/admin-curation-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  PLUGIN_OAUTH_APP_CLIENT_ID_MAX_LENGTH,
  PLUGIN_OAUTH_APP_SECRET_MAX_LENGTH,
  PLUGIN_OAUTH_TOKEN_METHOD_LABEL_KEYS,
} from '@/constants/plugin-connections.constants';
import { PluginOAuthTokenAuthMethod } from '@/enums/plugin-oauth-token-auth-method.enum';
import { useAdminOAuthAppForm } from '@/hooks/plugins/use-admin-oauth-app-form';
import type { PluginOAuthAppFormProps } from '@/types/plugin-oauth-apps.types';

/**
 * The fields of one platform app. The secret box is write-only: it starts empty, hides what is
 * typed, is never filled from the server, and a blank one on an edit keeps the stored secret.
 */
export function AdminPluginOAuthAppForm({
  initial,
  isSaving,
  errorKey,
  onSave,
  onCancel,
  t,
}: PluginOAuthAppFormProps): React.ReactElement {
  const form = useAdminOAuthAppForm(initial, onSave);
  const { values, errors } = form;
  const methodOptions = Object.values(PluginOAuthTokenAuthMethod).map((method) => ({
    value: method,
    label: t(PLUGIN_OAUTH_TOKEN_METHOD_LABEL_KEYS[method]),
  }));
  return (
    <form
      className="flex flex-col gap-4"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="oauth-app-name" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.name')}
        </label>
        <Input
          id="oauth-app-name"
          dir="ltr"
          value={values.name}
          disabled={form.isEdit}
          aria-invalid={errors.name !== undefined}
          aria-describedby="oauth-app-name-error"
          onChange={(event) => {
            form.setField('name', event.target.value);
          }}
        />
        <p className="text-muted-foreground text-xs">{t('pluginConnect.admin.fields.nameHelp')}</p>
        <AdminPluginFieldError id="oauth-app-name-error" messageKey={errors.name} t={t} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="oauth-app-client-id" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.clientId')}
        </label>
        <Input
          id="oauth-app-client-id"
          dir="ltr"
          maxLength={PLUGIN_OAUTH_APP_CLIENT_ID_MAX_LENGTH}
          value={values.clientId}
          aria-invalid={errors.clientId !== undefined}
          aria-describedby="oauth-app-clientId-error"
          onChange={(event) => {
            form.setField('clientId', event.target.value);
          }}
        />
        <AdminPluginFieldError id="oauth-app-clientId-error" messageKey={errors.clientId} t={t} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="oauth-app-secret" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.clientSecret')}
        </label>
        <Input
          id="oauth-app-secret"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          maxLength={PLUGIN_OAUTH_APP_SECRET_MAX_LENGTH}
          value={values.clientSecret}
          placeholder={
            form.hasStoredSecret ? t('pluginConnect.admin.fields.secretStoredPlaceholder') : ''
          }
          aria-invalid={errors.clientSecret !== undefined}
          aria-describedby="oauth-app-clientSecret-error oauth-app-secret-help"
          onChange={(event) => {
            form.setField('clientSecret', event.target.value);
          }}
        />
        <p id="oauth-app-secret-help" className="text-muted-foreground text-xs">
          {t('pluginConnect.admin.fields.secretHelp')}
        </p>
        <AdminPluginFieldError
          id="oauth-app-clientSecret-error"
          messageKey={errors.clientSecret}
          t={t}
        />
      </div>

      <AdminCurationSelect
        id="oauth-app-method"
        label={t('pluginConnect.admin.fields.tokenMethod')}
        value={values.tokenAuthMethod}
        options={methodOptions}
        disabled={isSaving}
        onChange={(value) => {
          const method = Object.values(PluginOAuthTokenAuthMethod).find((m) => m === value);
          if (method !== undefined) {
            form.setField('tokenAuthMethod', method);
          }
        }}
      />

      <div className="space-y-1.5">
        <label htmlFor="oauth-app-slugs" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.slugs')}
        </label>
        <Input
          id="oauth-app-slugs"
          dir="ltr"
          value={values.slugsText}
          aria-invalid={errors.slugsText !== undefined}
          aria-describedby="oauth-app-slugsText-error oauth-app-slugs-help"
          onChange={(event) => {
            form.setField('slugsText', event.target.value);
          }}
        />
        <p id="oauth-app-slugs-help" className="text-muted-foreground text-xs">
          {t('pluginConnect.admin.fields.slugsHelp')}
        </p>
        <AdminPluginFieldError id="oauth-app-slugsText-error" messageKey={errors.slugsText} t={t} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="oauth-app-params" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.extraParams')}
        </label>
        <Textarea
          id="oauth-app-params"
          dir="ltr"
          rows={3}
          value={values.extraParamsText}
          aria-invalid={errors.extraParamsText !== undefined}
          aria-describedby="oauth-app-extraParamsText-error oauth-app-params-help"
          onChange={(event) => {
            form.setField('extraParamsText', event.target.value);
          }}
        />
        <p id="oauth-app-params-help" className="text-muted-foreground text-xs">
          {t('pluginConnect.admin.fields.extraParamsHelp')}
        </p>
        <AdminPluginFieldError
          id="oauth-app-extraParamsText-error"
          messageKey={errors.extraParamsText}
          t={t}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="oauth-app-separator" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.scopeSeparator')}
        </label>
        <Input
          id="oauth-app-separator"
          dir="ltr"
          maxLength={1}
          className="w-20"
          value={values.scopeSeparator}
          aria-invalid={errors.scopeSeparator !== undefined}
          aria-describedby="oauth-app-scopeSeparator-error"
          onChange={(event) => {
            form.setField('scopeSeparator', event.target.value);
          }}
        />
        <AdminPluginFieldError
          id="oauth-app-scopeSeparator-error"
          messageKey={errors.scopeSeparator}
          t={t}
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <label htmlFor="oauth-app-pkce" className="text-sm font-medium">
          {t('pluginConnect.admin.fields.usePkce')}
        </label>
        <Switch
          id="oauth-app-pkce"
          checked={values.usePkce}
          onCheckedChange={(checked) => {
            form.setField('usePkce', checked);
          }}
        />
      </div>

      {errorKey === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {t(errorKey)}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={isSaving} onClick={onCancel}>
          {t('pluginConnect.connections.cancel')}
        </Button>
        <Button type="submit" disabled={isSaving}>
          {isSaving ? t('pluginConnect.admin.saving') : t('pluginConnect.admin.save')}
        </Button>
      </div>
    </form>
  );
}
