import type { PluginOAuthReturnReason } from '@/enums/plugin-oauth-return-reason.enum';
import type { PluginOAuthTargetKind } from '@/enums/plugin-oauth-target-kind.enum';

import type { PluginsTranslate } from './plugins.types';

/** The installed plugin or the own server a sign-in is for. */
export type PluginOAuthTarget = { kind: PluginOAuthTargetKind; id: string };

/** What the query string says after the provider sent the user back. */
export type PluginOAuthReturn = {
  connected: boolean;
  reason: PluginOAuthReturnReason | null;
  serverId: string | null;
};

export type UsePluginOAuthSignInReturn = {
  signIn: () => void;
  isStarting: boolean;
  errorMessage: string | null;
};

export type PluginOAuthSignInButtonProps = {
  target: PluginOAuthTarget;
  /** The plugin or server name, for the button's accessible name. */
  name: string;
  t: PluginsTranslate;
};

export type PluginOAuthNotice = { connected: boolean; title: string; description: string };

export type UsePluginOAuthReturnState = {
  notice: PluginOAuthNotice | null;
  dismissLabel: string;
  dismiss: () => void;
};

export type PluginOAuthRedirectUriProps = { t: PluginsTranslate };
