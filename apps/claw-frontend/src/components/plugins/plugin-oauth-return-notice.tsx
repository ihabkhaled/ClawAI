import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { AlertVariant } from '@/enums/alert-variant.enum';
import { usePluginOAuthReturn } from '@/hooks/plugins/use-plugin-oauth-return';

/** What happened after the provider sent the user back. Renders nothing on an ordinary visit. */
export function PluginOAuthReturnNotice(): React.ReactElement | null {
  const { notice, dismissLabel, dismiss } = usePluginOAuthReturn();
  if (notice === null) {
    return null;
  }
  return (
    <Alert
      className="mb-4"
      variant={notice.connected ? AlertVariant.Success : AlertVariant.Error}
      title={notice.title}
      description={notice.description}
      action={
        <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
          {dismissLabel}
        </Button>
      }
    />
  );
}
