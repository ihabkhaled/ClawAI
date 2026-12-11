import { Loader2, LogIn } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { usePluginOAuthSignIn } from '@/hooks/plugins/use-plugin-oauth-sign-in';
import type { PluginOAuthSignInButtonProps } from '@/types/plugin-oauth.types';

/** "Sign in" for an OAuth plugin or server, with the reason under it when it could not start. */
export function PluginOAuthSignInButton({
  target,
  name,
  t,
}: PluginOAuthSignInButtonProps): React.ReactElement {
  const state = usePluginOAuthSignIn(target);
  const Icon = state.isStarting ? Loader2 : LogIn;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        disabled={state.isStarting}
        aria-label={t('pluginsOAuth.signInTo', { value: name })}
        onClick={state.signIn}
      >
        <Icon
          className={state.isStarting ? 'me-2 h-4 w-4 animate-spin' : 'me-2 h-4 w-4'}
          aria-hidden="true"
        />
        {state.isStarting ? t('pluginsOAuth.starting') : t('pluginsOAuth.signIn')}
      </Button>
      {state.errorMessage === null ? null : (
        <p role="alert" className="text-destructive text-xs">
          {state.errorMessage}
        </p>
      )}
    </div>
  );
}
