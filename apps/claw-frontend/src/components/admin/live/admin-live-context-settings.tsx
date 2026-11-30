import { AdminLiveNumberField } from '@/components/admin/live/admin-live-number-field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  LIVE_CONTEXT_BRIEF_FIELDS,
  LIVE_VISION_BILLING_LABEL_KEYS,
} from '@/constants/live.constants';
import { LivePolicyFlag, LiveVisionBilling } from '@/enums/live.enum';
import type { AdminLivePolicyPartProps } from '@/types/live-admin.types';

/** Vision billing, the Twitch client id and the research-backed context card's budgets. */
export function AdminLiveContextSettings({
  values,
  form,
  t,
}: AdminLivePolicyPartProps): React.ReactElement {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="admin-live-vision-billing" className="text-sm font-medium">
            {t('featureAccess.liveAdmin.visionBilling')}
          </label>
          <Select value={values.visionBilling} onValueChange={form.setVisionBilling}>
            <SelectTrigger id="admin-live-vision-billing" className="touch:min-h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(LiveVisionBilling).map((billing) => (
                <SelectItem key={billing} value={billing}>
                  {t(LIVE_VISION_BILLING_LABEL_KEYS[billing])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="admin-live-twitch" className="text-sm font-medium">
            {t('featureAccess.liveAdmin.twitchClientId')}
          </label>
          <Input
            id="admin-live-twitch"
            dir="ltr"
            autoComplete="off"
            value={values.twitchClientId}
            aria-invalid={form.invalidField === 'twitchClientId'}
            aria-describedby="admin-live-twitch-help"
            onChange={(event) => form.setTwitchClientId(event.target.value)}
          />
          <p id="admin-live-twitch-help" className="text-muted-foreground text-xs">
            {t('featureAccess.liveAdmin.twitchHelp')}
          </p>
        </div>
      </div>
      <fieldset
        className="border-border flex flex-col gap-3 rounded-lg border p-3"
        data-testid="admin-live-context-brief"
      >
        <legend className="text-foreground px-1 text-sm font-semibold">
          {t('featureAccess.liveAdmin.contextTitle')}
        </legend>
        <p className="text-muted-foreground text-xs">{t('featureAccess.liveAdmin.contextHelp')}</p>
        <label className="text-foreground flex items-center gap-2 text-sm">
          <Switch
            checked={values.contextBriefEnabled}
            onCheckedChange={(checked) => form.setFlag(LivePolicyFlag.CONTEXT_BRIEF, checked)}
          />
          {t('featureAccess.liveAdmin.contextEnabled')}
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LIVE_CONTEXT_BRIEF_FIELDS.map((option) => (
            <AdminLiveNumberField
              key={option.field}
              id={`admin-live-context-${option.field}`}
              label={t(`featureAccess.liveAdmin.context.${option.field}`, {
                min: option.min,
                max: option.max,
              })}
              value={values.contextBrief[option.field]}
              invalid={form.invalidField === `contextBrief.${option.field}`}
              onChange={(value) => form.setContextBrief(option.field, value)}
            />
          ))}
        </div>
      </fieldset>
    </>
  );
}
