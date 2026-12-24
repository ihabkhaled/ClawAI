import type { AdminPluginFieldErrorProps } from '@/types/plugin-oauth-apps.types';

/** The message under a form field, spoken when it appears. Nothing while the field is fine. */
export function AdminPluginFieldError({
  id,
  messageKey,
  t,
}: AdminPluginFieldErrorProps): React.ReactElement | null {
  if (messageKey === undefined) {
    return null;
  }
  return (
    <p id={id} role="alert" className="text-destructive text-xs">
      {t(messageKey)}
    </p>
  );
}
