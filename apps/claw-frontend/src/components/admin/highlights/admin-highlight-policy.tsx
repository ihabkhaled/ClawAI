import { AdminHighlightModelChain } from '@/components/admin/highlights/admin-highlight-model-chain';
import { AdminHighlightPolicyProblem } from '@/components/admin/highlights/admin-highlight-policy-problem';
import { AdminHighlightPolicyRows } from '@/components/admin/highlights/admin-highlight-policy-rows';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  HIGHLIGHT_POLICY_SWITCH_DEFAULTS,
  HIGHLIGHT_POLICY_SWITCH_HINTS,
  HIGHLIGHT_POLICY_SWITCH_KEYS,
} from '@/constants/highlight-admin.constants';
import { HighlightPolicyChain, HighlightPolicySwitch } from '@/enums/highlight.enum';
import type { AdminHighlightPolicySectionProps } from '@/types/highlight-admin.types';

/** The versioned policy: switches, per-plan limits and prices, platform limits and model chains. */
export function AdminHighlightPolicy({
  policy,
  t,
}: AdminHighlightPolicySectionProps): React.ReactElement {
  const { config } = policy;
  return (
    <section aria-labelledby="admin-highlight-policy" className="flex flex-col gap-4">
      <h2 id="admin-highlight-policy" className="text-base font-semibold">
        {t('highlights.admin.policyTitle')}
      </h2>
      {policy.isLoading ? (
        <p className="text-muted-foreground text-sm">{t('highlights.admin.loading')}</p>
      ) : null}
      {policy.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-destructive text-sm">{t('highlights.admin.error')}</p>
          <Button variant="outline" size="sm" onClick={policy.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {config === null || policy.version === null ? null : (
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            policy.save();
          }}
        >
          <p className="text-muted-foreground text-sm">
            {t('highlights.admin.policyVersion', { version: policy.version })}
          </p>
          <div className="flex flex-col gap-2">
            {Object.values(HighlightPolicySwitch).map((key) => (
              <div key={key} className="flex flex-col gap-1">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    // Only a switch added after version 1 can be absent: most default to on.
                    checked={config[key] ?? HIGHLIGHT_POLICY_SWITCH_DEFAULTS[key]}
                    onCheckedChange={(checked) => policy.setSwitch(key, checked === true)}
                    aria-describedby={
                      HIGHLIGHT_POLICY_SWITCH_HINTS[key] === undefined
                        ? undefined
                        : `policy-switch-${key}-hint`
                    }
                  />
                  {t(HIGHLIGHT_POLICY_SWITCH_KEYS[key])}
                </label>
                {HIGHLIGHT_POLICY_SWITCH_HINTS[key] === undefined ? null : (
                  <p id={`policy-switch-${key}-hint`} className="text-muted-foreground text-xs">
                    {t(HIGHLIGHT_POLICY_SWITCH_HINTS[key])}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <label htmlFor="policy-denied" className="text-sm font-medium">
              {t('highlights.admin.deniedPlatforms')}
            </label>
            <Input
              id="policy-denied"
              name="policy-denied"
              dir="ltr"
              value={policy.deniedPlatforms}
              aria-describedby="policy-denied-hint"
              onChange={(event) => policy.setDeniedPlatforms(event.target.value)}
            />
            <p id="policy-denied-hint" className="text-muted-foreground text-xs">
              {t('highlights.admin.deniedPlatformsHint')}
            </p>
          </div>
          <h3 className="text-sm font-semibold">{t('highlights.admin.plansTitle')}</h3>
          {policy.plans.map((plan) => (
            <details key={plan.slug ?? ''} className="border-border rounded-lg border p-3">
              <summary className="touch:min-h-11 cursor-pointer text-sm font-medium">
                {plan.slug === null ? t('highlights.admin.defaultPlan') : <bdi>{plan.slug}</bdi>}
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={plan.enabled}
                    onCheckedChange={(checked) =>
                      policy.setPlanEnabled(plan.slug, checked === true)
                    }
                  />
                  {t('highlights.admin.planEnabled')}
                </label>
                {plan.enabledProblem === null ? null : (
                  <AdminHighlightPolicyProblem
                    id="policy-default-plan-problem"
                    problem={plan.enabledProblem}
                    t={t}
                  />
                )}
                <AdminHighlightPolicyRows rows={plan.rows} onChange={policy.setText} t={t} />
              </div>
            </details>
          ))}
          <h3 className="text-sm font-semibold">{t('highlights.admin.limitsTitle')}</h3>
          <AdminHighlightPolicyRows rows={policy.globalRows} onChange={policy.setText} t={t} />
          <div className="flex flex-col gap-2" data-testid="admin-highlight-added-settings">
            <h3 className="text-sm font-semibold">
              {t('featureAccess.highlightAdmin.freeAndProbesTitle')}
            </h3>
            <p className="text-muted-foreground text-xs">
              {t('featureAccess.highlightAdmin.rollbackWarning')}
            </p>
            <AdminHighlightPolicyRows rows={policy.addedRows} onChange={policy.setText} t={t} />
          </div>
          <AdminHighlightModelChain
            chain={HighlightPolicyChain.VISION}
            titleKey="highlights.admin.visionChain"
            refs={config.platformModelChains.vision}
            catalog={policy.modelCatalog}
            onChange={policy.setChain}
            t={t}
          />
          <AdminHighlightModelChain
            chain={HighlightPolicyChain.TEXT}
            titleKey="highlights.admin.textChain"
            refs={config.platformModelChains.text}
            catalog={policy.modelCatalog}
            onChange={policy.setChain}
            t={t}
          />
          <AdminHighlightModelChain
            chain={HighlightPolicyChain.SPEECH}
            titleKey="highlights.admin.speechChain"
            refs={config.platformModelChains.speech ?? []}
            catalog={policy.modelCatalog}
            onChange={policy.setChain}
            t={t}
          />
          <AdminHighlightModelChain
            chain={HighlightPolicyChain.SPEECH_CLIP}
            titleKey="highlights.admin.speechClipChain"
            refs={config.platformModelChains.speechClip ?? []}
            catalog={policy.modelCatalog}
            onChange={policy.setChain}
            t={t}
          />
          <div className="space-y-1">
            <label htmlFor="policy-note" className="text-sm font-medium">
              {t('highlights.admin.noteLabel')}
            </label>
            <Input
              id="policy-note"
              name="policy-note"
              value={policy.note}
              onChange={(event) => policy.setNote(event.target.value)}
            />
          </div>
          {policy.hasInvalid ? (
            <p role="alert" className="text-destructive text-sm">
              {t('highlights.admin.invalidValues')}
            </p>
          ) : null}
          <Button
            type="submit"
            className="self-start"
            disabled={!policy.isDirty || policy.hasInvalid || policy.isSaving}
            isLoading={policy.isSaving}
          >
            {t('highlights.admin.save')}
          </Button>
        </form>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <label htmlFor="policy-rollback" className="text-sm font-medium">
            {t('highlights.admin.rollbackLabel')}
          </label>
          <Input
            id="policy-rollback"
            name="policy-rollback"
            inputMode="numeric"
            dir="ltr"
            value={policy.rollbackVersion}
            onChange={(event) => policy.setRollbackVersion(event.target.value)}
          />
        </div>
        <Button
          variant="outline"
          onClick={policy.rollback}
          disabled={policy.rollbackVersion.trim() === '' || policy.isSaving}
        >
          {t('highlights.admin.rollback')}
        </Button>
      </div>
    </section>
  );
}
