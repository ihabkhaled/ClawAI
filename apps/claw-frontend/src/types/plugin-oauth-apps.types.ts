import type { PluginOAuthTokenAuthMethod } from '@/enums/plugin-oauth-token-auth-method.enum';

import type { PluginsTranslate } from './plugins.types';

/**
 * One OAuth app an admin registered with a platform's provider, as the server shows it.
 * The secret is never in it: `hasSecret` says only whether one is stored.
 */
export type PluginOAuthAppView = {
  name: string;
  clientId: string;
  hasSecret: boolean;
  tokenAuthMethod: PluginOAuthTokenAuthMethod;
  scopeSeparator: string;
  extraAuthorizeParams: Record<string, string>;
  usePkce: boolean;
  authorizeUrl: string | null;
  tokenUrl: string | null;
  revocationUrl: string | null;
  /** The catalogue slugs this app serves (one Google app serves Drive, Gmail, Docs, Sheets, Calendar). */
  slugs: string[];
  updatedAt: string;
};

/** The save. `clientSecret` is sent only when the admin typed one; leaving it out keeps the stored secret. */
export type PutPluginOAuthAppBody = {
  clientId: string;
  clientSecret?: string;
  tokenAuthMethod: PluginOAuthTokenAuthMethod;
  scopeSeparator: string;
  extraAuthorizeParams: Record<string, string>;
  usePkce: boolean;
  /** The server resets an address it is not sent, so an edit sends the stored ones back. */
  authorizeUrl: string | null;
  tokenUrl: string | null;
  revocationUrl: string | null;
  slugs: string[];
};

export type PutPluginOAuthAppVariables = { name: string; body: PutPluginOAuthAppBody };

/** What "check and publish ready platforms" did. */
export type PluginPublishReadyView = {
  checked: number;
  published: number;
  signInOnly: number;
  notReady: number;
  failed: number;
  /** Ready platforms this run did not reach (the per-run cap): run it again. */
  remaining: number;
};

/** The form as typed. The secret lives here only until it is sent, and is never read back. */
export type PluginOAuthAppFormValues = {
  name: string;
  clientId: string;
  clientSecret: string;
  tokenAuthMethod: PluginOAuthTokenAuthMethod;
  scopeSeparator: string;
  extraParamsText: string;
  usePkce: boolean;
  slugsText: string;
};

export type PluginOAuthAppFormErrors = Partial<Record<keyof PluginOAuthAppFormValues, string>>;

export type PluginOAuthAppsTabProps = { t: PluginsTranslate };

export type PluginOAuthAppRowProps = {
  app: PluginOAuthAppView;
  onEdit: (app: PluginOAuthAppView) => void;
  onDelete: (app: PluginOAuthAppView) => void;
  t: PluginsTranslate;
};

export type PluginOAuthAppDialogProps = {
  open: boolean;
  initial: PluginOAuthAppView | null;
  isSaving: boolean;
  errorKey: string | null;
  onSave: (variables: PutPluginOAuthAppVariables) => void;
  onClose: () => void;
  t: PluginsTranslate;
};

export type PluginPlatformSetupListProps = {
  platforms: Array<{ slug: string; name: string; needsAdminSetup: boolean }>;
  t: PluginsTranslate;
};

export type PluginPublishReadyPanelProps = {
  drafts: ReadonlyArray<{ slug: string; name: string }>;
  selected: readonly string[];
  onToggle: (slug: string, checked: boolean) => void;
  isPublishing: boolean;
  failed: boolean;
  result: PluginPublishReadyView | null;
  onPublish: () => void;
  t: PluginsTranslate;
};

export type PluginOAuthAppFormProps = {
  initial: PluginOAuthAppView | null;
  isSaving: boolean;
  errorKey: string | null;
  onSave: (variables: PutPluginOAuthAppVariables) => void;
  onCancel: () => void;
  t: PluginsTranslate;
};

export type AdminPluginFieldErrorProps = {
  id: string;
  messageKey: string | undefined;
  t: PluginsTranslate;
};
