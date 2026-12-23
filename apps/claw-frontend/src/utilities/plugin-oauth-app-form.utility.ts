import { PLUGIN_SLUG_PATTERN } from '@/constants/plugin-connect.constants';
import {
  PLUGIN_OAUTH_APP_CLIENT_ID_MAX_LENGTH,
  PLUGIN_OAUTH_APP_ERROR_FALLBACK_KEY,
  PLUGIN_OAUTH_APP_ERROR_KEYS,
  PLUGIN_OAUTH_APP_MAX_PARAMS,
  PLUGIN_OAUTH_APP_MAX_SLUGS,
  PLUGIN_OAUTH_APP_NAME_PATTERN,
  PLUGIN_OAUTH_APP_PARAM_NAME_PATTERN,
  PLUGIN_OAUTH_APP_PARAM_VALUE_MAX_LENGTH,
  PLUGIN_OAUTH_APP_SECRET_MAX_LENGTH,
} from '@/constants/plugin-connections.constants';
import { PluginOAuthTokenAuthMethod } from '@/enums/plugin-oauth-token-auth-method.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type {
  PluginOAuthAppFormErrors,
  PluginOAuthAppFormValues,
  PluginOAuthAppView,
  PutPluginOAuthAppBody,
} from '@/types/plugin-oauth-apps.types';

/** An empty form: a secret-based app that sends the secret in the body and uses PKCE. */
export function emptyOAuthAppForm(): PluginOAuthAppFormValues {
  return {
    name: '',
    clientId: '',
    clientSecret: '',
    tokenAuthMethod: PluginOAuthTokenAuthMethod.ClientSecretPost,
    scopeSeparator: ' ',
    extraParamsText: '',
    usePkce: true,
    slugsText: '',
  };
}

/** The form of an app being edited. The secret is never read back, so its box starts empty. */
export function oauthAppFormFromView(app: PluginOAuthAppView): PluginOAuthAppFormValues {
  return {
    name: app.name,
    clientId: app.clientId,
    clientSecret: '',
    tokenAuthMethod: app.tokenAuthMethod,
    scopeSeparator: app.scopeSeparator,
    extraParamsText: Object.entries(app.extraAuthorizeParams)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n'),
    usePkce: app.usePkce,
    slugsText: app.slugs.join(', '),
  };
}

/** `key=value` per line, blank lines ignored. Null when a line is not a valid pair. */
export function parseExtraParams(text: string): Record<string, string> | null {
  const params: Record<string, string> = {};
  for (const line of text.split('\n').map((entry) => entry.trim())) {
    if (line === '') {
      continue;
    }
    const at = line.indexOf('=');
    const key = at === -1 ? '' : line.slice(0, at).trim();
    const value = at === -1 ? '' : line.slice(at + 1).trim();
    if (
      !PLUGIN_OAUTH_APP_PARAM_NAME_PATTERN.test(key) ||
      value.length > PLUGIN_OAUTH_APP_PARAM_VALUE_MAX_LENGTH
    ) {
      return null;
    }
    params[key] = value;
  }
  return Object.keys(params).length <= PLUGIN_OAUTH_APP_MAX_PARAMS ? params : null;
}

/** Slugs separated by commas, spaces or lines; repeats dropped. */
export function parseSlugs(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter((slug) => slug !== ''))];
}

/** Errors as translation keys, per field. Empty when the form can be sent. */
export function validateOAuthAppForm(
  values: PluginOAuthAppFormValues,
  isEdit: boolean,
  hasSecret: boolean,
): PluginOAuthAppFormErrors {
  const errors: PluginOAuthAppFormErrors = {};
  if (!PLUGIN_OAUTH_APP_NAME_PATTERN.test(values.name)) {
    errors.name = 'pluginConnect.admin.errors.name';
  }
  const clientId = values.clientId.trim();
  if (clientId === '' || clientId.length > PLUGIN_OAUTH_APP_CLIENT_ID_MAX_LENGTH) {
    errors.clientId = 'pluginConnect.admin.errors.clientId';
  }
  const needsSecret = values.tokenAuthMethod !== PluginOAuthTokenAuthMethod.None;
  const secretKept = isEdit && hasSecret;
  if (needsSecret && values.clientSecret === '' && !secretKept) {
    errors.clientSecret = 'pluginConnect.admin.errors.secretRequired';
  }
  if (values.clientSecret.length > PLUGIN_OAUTH_APP_SECRET_MAX_LENGTH) {
    errors.clientSecret = 'pluginConnect.admin.errors.secretTooLong';
  }
  if (values.scopeSeparator === '' || values.scopeSeparator.length > 1) {
    errors.scopeSeparator = 'pluginConnect.admin.errors.separator';
  }
  if (parseExtraParams(values.extraParamsText) === null) {
    errors.extraParamsText = 'pluginConnect.admin.errors.params';
  }
  const slugs = parseSlugs(values.slugsText);
  if (
    slugs.length > PLUGIN_OAUTH_APP_MAX_SLUGS ||
    slugs.some((slug) => !PLUGIN_SLUG_PATTERN.test(slug))
  ) {
    errors.slugsText = 'pluginConnect.admin.errors.slugs';
  }
  return errors;
}

/** The save body. The secret is included only when one was typed: leaving it out keeps the stored one. */
export function buildOAuthAppBody(
  values: PluginOAuthAppFormValues,
  initial: PluginOAuthAppView | null,
): PutPluginOAuthAppBody {
  return {
    clientId: values.clientId.trim(),
    ...(values.clientSecret === '' ? {} : { clientSecret: values.clientSecret }),
    tokenAuthMethod: values.tokenAuthMethod,
    scopeSeparator: values.scopeSeparator,
    extraAuthorizeParams: parseExtraParams(values.extraParamsText) ?? {},
    usePkce: values.usePkce,
    authorizeUrl: initial?.authorizeUrl ?? null,
    tokenUrl: initial?.tokenUrl ?? null,
    revocationUrl: initial?.revocationUrl ?? null,
    slugs: parseSlugs(values.slugsText),
  };
}

/** The key for a failed OAuth-apps call; an unknown code reads as the general sentence. */
export function oauthAppErrorKey(error: unknown): string {
  if (error instanceof ApiClientError && error.code !== undefined) {
    const key = Object.hasOwn(PLUGIN_OAUTH_APP_ERROR_KEYS, error.code)
      ? PLUGIN_OAUTH_APP_ERROR_KEYS[error.code]
      : undefined;
    if (key !== undefined) {
      return key;
    }
  }
  return PLUGIN_OAUTH_APP_ERROR_FALLBACK_KEY;
}
