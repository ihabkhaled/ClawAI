import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import type { DeepResearchAdminPublicSwitchProps } from '@/types/deep-research-hub.types';

/** `deep_research.public`: whether billing and pricing show the Deep research line of each plan. */
export function DeepResearchAdminPublicSwitch({
  t,
  control,
}: DeepResearchAdminPublicSwitchProps): React.ReactElement | null {
  if (!control.canRead) {
    return null;
  }
  return (
    <Card data-testid="deep-hub-public">
      <CardHeader>
        <CardTitle>{t('deepResearchHub.publicSwitch.title')}</CardTitle>
        <CardDescription>{t('deepResearchHub.publicSwitch.hint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {control.isError ? (
          <p role="alert" className="text-destructive text-sm">
            {t('deepResearchHub.publicSwitch.loadFailed')}
          </p>
        ) : (
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm font-medium">{t('deepResearchHub.publicSwitch.label')}</span>
            {/* The shared Switch passes on `aria-label` only. */}
            <Switch
              aria-label={t('deepResearchHub.publicSwitch.label')}
              checked={control.isOn === true}
              disabled={control.isOn === null || !control.canWrite || control.isSaving}
              onCheckedChange={control.change}
            />
          </div>
        )}
        {control.canWrite ? null : (
          <p className="text-muted-foreground text-xs" data-testid="deep-hub-public-readonly">
            {t('deepResearchHub.publicSwitch.readOnly')}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
