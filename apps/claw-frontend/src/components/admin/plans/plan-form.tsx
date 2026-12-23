'use client';

import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  PAYG_CREDIT_PERCENT_BPS_MAX,
  PLAN_CREDIT_FREE_REQUESTS_LIMIT,
  PLAN_MAX_INSTALLED_PLUGINS_LIMIT,
  PLAN_MAX_PLUGIN_CALLS_PER_DAY_LIMIT,
  PLAN_MAX_USER_MCP_SERVERS_LIMIT,
  PLAN_TRIAL_MAX_DAYS,
  PLAN_TRIAL_MIN_DAYS,
} from '@/constants/plan.constants';
import type { PlanFormProps } from '@/types';
import { resolvePlanSubmitLabelKey } from '@/utilities';

import { PlanDeepResearchFields } from './plan-deep-research-fields';
import { PlanFeatureAccessFields } from './plan-feature-access-fields';
import { PlanFileAllowanceFields } from './plan-file-allowance-fields';
import { PlanNullableLimitField } from './plan-nullable-limit-field';

export function PlanForm({
  state,
  fieldErrors,
  setField,
  paygCreditPreview,
  onSubmit,
  onCancel,
  isSubmitting,
  isEdit,
  submitErrorMessage,
  deepResearchSizeFacts,
  t,
}: PlanFormProps): ReactElement {
  const handleSubmit: React.FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form onSubmit={handleSubmit} className="grid max-w-3xl grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-name" className="text-sm font-medium">
            {t('adminPlans.form.name')}
          </label>
          <Input
            id="plan-name"
            value={state.name}
            onChange={(e) => setField('name', e.target.value)}
            placeholder={t('adminPlans.form.namePlaceholder')}
            aria-invalid={fieldErrors.name !== undefined}
          />
          {fieldErrors.name !== undefined ? (
            <p className="text-destructive text-xs">{fieldErrors.name}</p>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-slug" className="text-sm font-medium">
            {t('adminPlans.form.slug')}
          </label>
          <Input
            id="plan-slug"
            value={state.slug}
            onChange={(e) => setField('slug', e.target.value)}
            disabled={isEdit}
            placeholder="pro"
            aria-invalid={fieldErrors.slug !== undefined}
          />
          <p className="text-muted-foreground text-xs">{t('adminPlans.form.slugHelp')}</p>
          {fieldErrors.slug !== undefined ? (
            <p className="text-destructive text-xs">{fieldErrors.slug}</p>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2">
        <label htmlFor="plan-description" className="text-sm font-medium">
          {t('adminPlans.form.description')}
        </label>
        <Textarea
          id="plan-description"
          value={state.description}
          onChange={(e) => setField('description', e.target.value)}
          rows={2}
        />
        {fieldErrors.description !== undefined ? (
          <p className="text-destructive text-xs">{fieldErrors.description}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-daily-quota" className="text-sm font-medium">
            {t('adminPlans.form.dailyTokenQuota')}
          </label>
          <Input
            id="plan-daily-quota"
            type="number"
            min={0}
            value={state.dailyTokenQuota}
            onChange={(e) => setField('dailyTokenQuota', e.target.value)}
            aria-invalid={fieldErrors.dailyTokenQuota !== undefined}
          />
          <p className="text-muted-foreground text-xs">
            {t('adminPlans.form.dailyTokenQuotaHelp')}
          </p>
          {fieldErrors.dailyTokenQuota !== undefined ? (
            <p className="text-destructive text-xs">{fieldErrors.dailyTokenQuota}</p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-weekly-quota" className="text-sm font-medium">
            {t('adminPlans.form.weeklyTokenQuota')}
          </label>
          <Input
            id="plan-weekly-quota"
            type="number"
            min={0}
            value={state.weeklyTokenQuota}
            onChange={(e) => setField('weeklyTokenQuota', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
            aria-invalid={fieldErrors.weeklyTokenQuota !== undefined}
          />
          {fieldErrors.weeklyTokenQuota !== undefined ? (
            <p className="text-destructive text-xs">{fieldErrors.weeklyTokenQuota}</p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-monthly-quota" className="text-sm font-medium">
            {t('adminPlans.form.monthlyTokenQuota')}
          </label>
          <Input
            id="plan-monthly-quota"
            type="number"
            min={0}
            value={state.monthlyTokenQuota}
            onChange={(e) => setField('monthlyTokenQuota', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
            aria-invalid={fieldErrors.monthlyTokenQuota !== undefined}
          />
          {fieldErrors.monthlyTokenQuota !== undefined ? (
            <p className="text-destructive text-xs">{fieldErrors.monthlyTokenQuota}</p>
          ) : null}
        </div>
      </div>

      {/* Two different numbers that a single mislabelled field used to conflate.
          The RATE decides what the customer is granted; the CEILING is an
          internal fair-use bound on total weighted spend and grants nothing.
          They sit together so the difference is read once rather than guessed. */}
      <div className="grid grid-cols-1 gap-2">
        <label htmlFor="plan-payg-credit-percent" className="text-sm font-medium">
          {t('adminPlans.form.paygCreditPercent')}
        </label>
        <Input
          id="plan-payg-credit-percent"
          type="number"
          min={0}
          max={PAYG_CREDIT_PERCENT_BPS_MAX}
          step={1}
          value={state.paygCreditPercentBps}
          onChange={(e) => setField('paygCreditPercentBps', e.target.value)}
          aria-invalid={fieldErrors.paygCreditPercentBps !== undefined}
          aria-describedby="plan-payg-credit-percent-help"
        />
        <p id="plan-payg-credit-percent-help" className="text-muted-foreground text-xs">
          {t('adminPlans.form.paygCreditPercentHelp')}
        </p>
        {paygCreditPreview === null ? null : (
          <p className="text-foreground text-xs font-medium">
            {t('adminPlans.form.paygCreditPercentPreview', {
              credit: paygCreditPreview.credit,
              price: paygCreditPreview.price,
            })}
          </p>
        )}
        {fieldErrors.paygCreditPercentBps !== undefined ? (
          <p className="text-destructive text-xs">{fieldErrors.paygCreditPercentBps}</p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-2">
        <label htmlFor="plan-fair-use-ceiling" className="text-sm font-medium">
          {t('adminPlans.form.monthlyFairUseCeiling')}
        </label>
        <Input
          id="plan-fair-use-ceiling"
          type="number"
          min={0}
          step={1}
          value={state.monthlyProviderCostCeilingMicroUsd}
          onChange={(e) => setField('monthlyProviderCostCeilingMicroUsd', e.target.value)}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          aria-invalid={fieldErrors.monthlyProviderCostCeilingMicroUsd !== undefined}
          aria-describedby="plan-fair-use-ceiling-help"
        />
        <p id="plan-fair-use-ceiling-help" className="text-muted-foreground text-xs">
          {t('adminPlans.form.monthlyFairUseCeilingHelp')}
        </p>
        {fieldErrors.monthlyProviderCostCeilingMicroUsd !== undefined ? (
          <p className="text-destructive text-xs">
            {fieldErrors.monthlyProviderCostCeilingMicroUsd}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-max-chats" className="text-sm font-medium">
            {t('adminPlans.form.maxChatsPerDay')}
          </label>
          <Input
            id="plan-max-chats"
            type="number"
            min={0}
            value={state.maxChatsPerDay}
            onChange={(e) => setField('maxChatsPerDay', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          />
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-max-messages" className="text-sm font-medium">
            {t('adminPlans.form.maxMessagesPerDay')}
          </label>
          <Input
            id="plan-max-messages"
            type="number"
            min={0}
            value={state.maxMessagesPerDay}
            onChange={(e) => setField('maxMessagesPerDay', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          />
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-max-workspaces" className="text-sm font-medium">
            {t('adminPlans.form.maxWorkspaceConnections')}
          </label>
          <Input
            id="plan-max-workspaces"
            type="number"
            min={0}
            value={state.maxWorkspaceConnections}
            onChange={(e) => setField('maxWorkspaceConnections', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          />
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-max-packs" className="text-sm font-medium">
            {t('adminPlans.form.maxContextPacks')}
          </label>
          <Input
            id="plan-max-packs"
            type="number"
            min={0}
            value={state.maxContextPacks}
            onChange={(e) => setField('maxContextPacks', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          />
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-max-memory" className="text-sm font-medium">
            {t('adminPlans.form.maxMemoryItems')}
          </label>
          <Input
            id="plan-max-memory"
            type="number"
            min={0}
            value={state.maxMemoryItems}
            onChange={(e) => setField('maxMemoryItems', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          />
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-max-video-seconds" className="text-sm font-medium">
            {t('adminPlans.form.maxVideoSeconds')}
          </label>
          <Input
            id="plan-max-video-seconds"
            type="number"
            min={0}
            value={state.maxVideoSeconds}
            onChange={(e) => setField('maxVideoSeconds', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
          />
        </div>
        <PlanNullableLimitField
          id="plan-max-installed-plugins"
          label={t('pluginsAccess.planForm.maxInstalledPlugins')}
          value={state.maxInstalledPlugins}
          max={PLAN_MAX_INSTALLED_PLUGINS_LIMIT}
          onChange={(next) => setField('maxInstalledPlugins', next)}
          unlimitedLabel={t('pluginsInstall.planForm.unlimited')}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
        />
        <PlanNullableLimitField
          id="plan-max-user-mcp-servers"
          label={t('pluginsAccess.planForm.maxUserMcpServers')}
          value={state.maxUserMcpServers}
          max={PLAN_MAX_USER_MCP_SERVERS_LIMIT}
          onChange={(next) => setField('maxUserMcpServers', next)}
          unlimitedLabel={t('pluginsInstall.planForm.unlimited')}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
        />
        <PlanNullableLimitField
          id="plan-max-plugin-calls-per-day"
          label={t('pluginsInstall.planForm.maxPluginCallsPerDay')}
          value={state.maxPluginCallsPerDay}
          max={PLAN_MAX_PLUGIN_CALLS_PER_DAY_LIMIT}
          onChange={(next) => setField('maxPluginCallsPerDay', next)}
          unlimitedLabel={t('pluginsInstall.planForm.unlimited')}
          placeholder={t('adminPlans.form.unlimitedPlaceholder')}
        />
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-credit-free-requests" className="text-sm font-medium">
            {t('adminPlans.form.creditConnectorFreeRequests')}
          </label>
          <Input
            id="plan-credit-free-requests"
            type="number"
            inputMode="numeric"
            min={0}
            max={PLAN_CREDIT_FREE_REQUESTS_LIMIT}
            step={1}
            value={state.creditConnectorFreeRequestsPerMonth}
            onChange={(e) => setField('creditConnectorFreeRequestsPerMonth', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
            aria-invalid={fieldErrors.creditConnectorFreeRequestsPerMonth !== undefined}
            aria-describedby="plan-credit-free-requests-help"
          />
          <p id="plan-credit-free-requests-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.creditConnectorFreeRequestsHelp')}
          </p>
          {fieldErrors.creditConnectorFreeRequestsPerMonth !== undefined ? (
            <p className="text-destructive text-xs" role="alert">
              {t(fieldErrors.creditConnectorFreeRequestsPerMonth)}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-credit-free-budget" className="text-sm font-medium">
            {t('adminPlans.form.creditConnectorFreeBudget')}
          </label>
          <Input
            id="plan-credit-free-budget"
            type="text"
            inputMode="decimal"
            value={state.creditConnectorFreeBudgetUsd}
            onChange={(e) => setField('creditConnectorFreeBudgetUsd', e.target.value)}
            aria-invalid={fieldErrors.creditConnectorFreeBudgetMicroUsd !== undefined}
            aria-describedby="plan-credit-free-budget-help"
          />
          <p id="plan-credit-free-budget-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.creditConnectorFreeBudgetHelp')}
          </p>
          {fieldErrors.creditConnectorFreeBudgetMicroUsd !== undefined ? (
            <p className="text-destructive text-xs" role="alert">
              {t(fieldErrors.creditConnectorFreeBudgetMicroUsd)}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-credit-free-max-model" className="text-sm font-medium">
            {t('adminPlans.form.creditConnectorFreeMaxModel')}
          </label>
          <Input
            id="plan-credit-free-max-model"
            type="text"
            inputMode="decimal"
            value={state.creditConnectorFreeMaxModelOutputUsd}
            onChange={(e) => setField('creditConnectorFreeMaxModelOutputUsd', e.target.value)}
            aria-invalid={fieldErrors.creditConnectorFreeMaxModelOutputMicroUsd !== undefined}
            aria-describedby="plan-credit-free-max-model-help"
          />
          <p id="plan-credit-free-max-model-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.creditConnectorFreeMaxModelHelp')}
          </p>
          {fieldErrors.creditConnectorFreeMaxModelOutputMicroUsd !== undefined ? (
            <p className="text-destructive text-xs" role="alert">
              {t(fieldErrors.creditConnectorFreeMaxModelOutputMicroUsd)}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-call-limit-input" className="text-sm font-medium">
            {t('adminPlans.form.callLimitInputTokens')}
          </label>
          <Input
            id="plan-call-limit-input"
            type="text"
            inputMode="numeric"
            value={state.maxInputTokensPerCall}
            onChange={(e) => setField('maxInputTokensPerCall', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
            aria-invalid={fieldErrors.maxInputTokensPerCall !== undefined}
            aria-describedby="plan-call-limit-input-help"
          />
          <p id="plan-call-limit-input-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.callLimitInputTokensHelp')}
          </p>
          {fieldErrors.maxInputTokensPerCall !== undefined ? (
            <p className="text-destructive text-xs" role="alert">
              {t(fieldErrors.maxInputTokensPerCall)}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-call-limit-output" className="text-sm font-medium">
            {t('adminPlans.form.callLimitOutputTokens')}
          </label>
          <Input
            id="plan-call-limit-output"
            type="text"
            inputMode="numeric"
            value={state.maxOutputTokensPerCall}
            onChange={(e) => setField('maxOutputTokensPerCall', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
            aria-invalid={fieldErrors.maxOutputTokensPerCall !== undefined}
            aria-describedby="plan-call-limit-output-help"
          />
          <p id="plan-call-limit-output-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.callLimitOutputTokensHelp')}
          </p>
          {fieldErrors.maxOutputTokensPerCall !== undefined ? (
            <p className="text-destructive text-xs" role="alert">
              {t(fieldErrors.maxOutputTokensPerCall)}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-call-limit-cost" className="text-sm font-medium">
            {t('adminPlans.form.callLimitCost')}
          </label>
          <Input
            id="plan-call-limit-cost"
            type="text"
            inputMode="decimal"
            value={state.maxCostPerCallUsd}
            onChange={(e) => setField('maxCostPerCallUsd', e.target.value)}
            placeholder={t('adminPlans.form.unlimitedPlaceholder')}
            aria-invalid={fieldErrors.maxCostPerCallMicroUsd !== undefined}
            aria-describedby="plan-call-limit-cost-help"
          />
          <p id="plan-call-limit-cost-help" className="text-muted-foreground text-xs">
            {t('adminPlans.form.callLimitCostHelp')}
          </p>
          {fieldErrors.maxCostPerCallMicroUsd !== undefined ? (
            <p className="text-destructive text-xs" role="alert">
              {t(fieldErrors.maxCostPerCallMicroUsd)}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 gap-2">
          <label htmlFor="plan-display-order" className="text-sm font-medium">
            {t('adminPlans.form.displayOrder')}
          </label>
          <Input
            id="plan-display-order"
            type="number"
            min={0}
            value={state.displayOrder}
            onChange={(e) => setField('displayOrder', e.target.value)}
          />
        </div>
      </div>

      <PlanFeatureAccessFields state={state} fieldErrors={fieldErrors} setField={setField} t={t} />
      <PlanDeepResearchFields
        state={state}
        fieldErrors={fieldErrors}
        setField={setField}
        sizeFacts={deepResearchSizeFacts}
        t={t}
      />
      <PlanFileAllowanceFields state={state} fieldErrors={fieldErrors} setField={setField} t={t} />

      <div className="border-border grid grid-cols-1 gap-3 rounded-lg border p-4">
        <h3 className="text-sm font-semibold">{t('adminPlans.form.featureGates')}</h3>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-is-public" className="text-sm">
            {t('adminPlans.form.isPublic')}
          </label>
          <Switch
            id="plan-is-public"
            checked={state.isPublic}
            onCheckedChange={(next) => setField('isPublic', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="space-y-0.5">
            <label htmlFor="plan-is-trial" className="text-sm">
              {t('adminPlans.form.isTrial')}
            </label>
            <p className="text-muted-foreground text-xs">{t('adminPlans.form.trialHelp')}</p>
          </div>
          <Switch
            id="plan-is-trial"
            checked={state.isTrial}
            onCheckedChange={(next) => setField('isTrial', next)}
          />
        </div>
        {state.isTrial ? (
          <div className="grid grid-cols-1 gap-1.5">
            <label htmlFor="plan-trial-days" className="text-sm">
              {t('adminPlans.form.trialDays')}
            </label>
            <Input
              id="plan-trial-days"
              type="number"
              inputMode="numeric"
              min={PLAN_TRIAL_MIN_DAYS}
              max={PLAN_TRIAL_MAX_DAYS}
              step={1}
              value={state.trialDurationDays}
              onChange={(e) => setField('trialDurationDays', e.target.value)}
              aria-invalid={fieldErrors.trialDurationDays !== undefined}
            />
            <p className="text-muted-foreground text-xs">{t('adminPlans.form.trialDaysHelp')}</p>
            {fieldErrors.trialDurationDays !== undefined ? (
              <p className="text-destructive text-xs" role="alert">
                {t(fieldErrors.trialDurationDays)}
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-compare" className="text-sm">
            {t('adminPlans.gate.allowCompareMode')}
          </label>
          <Switch
            id="plan-allow-compare"
            checked={state.allowCompareMode}
            onCheckedChange={(next) => setField('allowCompareMode', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-judge" className="text-sm">
            {t('adminPlans.gate.allowJudgeMode')}
          </label>
          <Switch
            id="plan-allow-judge"
            checked={state.allowJudgeMode}
            onCheckedChange={(next) => setField('allowJudgeMode', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-research" className="text-sm">
            {t('adminPlans.gate.allowResearchMode')}
          </label>
          <Switch
            id="plan-allow-research"
            checked={state.allowResearchMode}
            onCheckedChange={(next) => setField('allowResearchMode', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="space-y-0.5">
            <label htmlFor="plan-allow-critic" className="text-sm">
              {t('adminPlans.gate.allowCriticReview')}
            </label>
            <p className="text-muted-foreground text-xs">
              {t('adminPlans.featureAllowCriticReviewHint')}
            </p>
          </div>
          <Switch
            id="plan-allow-critic"
            checked={state.allowCriticReview}
            onCheckedChange={(next) => setField('allowCriticReview', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-workspaces" className="text-sm">
            {t('adminPlans.gate.allowWorkspaces')}
          </label>
          <Switch
            id="plan-allow-workspaces"
            checked={state.allowWorkspaces}
            onCheckedChange={(next) => setField('allowWorkspaces', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-memory" className="text-sm">
            {t('adminPlans.gate.allowMemory')}
          </label>
          <Switch
            id="plan-allow-memory"
            checked={state.allowMemory}
            onCheckedChange={(next) => setField('allowMemory', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-packs" className="text-sm">
            {t('adminPlans.gate.allowContextPacks')}
          </label>
          <Switch
            id="plan-allow-packs"
            checked={state.allowContextPacks}
            onCheckedChange={(next) => setField('allowContextPacks', next)}
          />
        </div>
      </div>

      <div className="border-border grid grid-cols-1 gap-3 rounded-lg border p-4">
        <h3 className="text-sm font-semibold">{t('adminPlans.form.orchestrationLabs')}</h3>
        <p className="text-muted-foreground text-xs">
          {t('adminPlans.form.orchestrationLabsHint')}
        </p>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-consensus" className="text-sm">
            {t('adminPlans.gate.allowConsensusMode')}
          </label>
          <Switch
            id="plan-allow-consensus"
            checked={state.allowConsensusMode}
            onCheckedChange={(next) => setField('allowConsensusMode', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-escalation" className="text-sm">
            {t('adminPlans.gate.allowEscalationChain')}
          </label>
          <Switch
            id="plan-allow-escalation"
            checked={state.allowEscalationChain}
            onCheckedChange={(next) => setField('allowEscalationChain', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-repair" className="text-sm">
            {t('adminPlans.gate.allowRepairLab')}
          </label>
          <Switch
            id="plan-allow-repair"
            checked={state.allowRepairLab}
            onCheckedChange={(next) => setField('allowRepairLab', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-decompose" className="text-sm">
            {t('adminPlans.gate.allowTaskDecomposer')}
          </label>
          <Switch
            id="plan-allow-decompose"
            checked={state.allowTaskDecomposer}
            onCheckedChange={(next) => setField('allowTaskDecomposer', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-best-of-n" className="text-sm">
            {t('adminPlans.gate.allowBestOfN')}
          </label>
          <Switch
            id="plan-allow-best-of-n"
            checked={state.allowBestOfN}
            onCheckedChange={(next) => setField('allowBestOfN', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-verifier" className="text-sm">
            {t('adminPlans.gate.allowVerifier')}
          </label>
          <Switch
            id="plan-allow-verifier"
            checked={state.allowVerifier}
            onCheckedChange={(next) => setField('allowVerifier', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-pipeline" className="text-sm">
            {t('adminPlans.gate.allowPipelineLab')}
          </label>
          <Switch
            id="plan-allow-pipeline"
            checked={state.allowPipelineLab}
            onCheckedChange={(next) => setField('allowPipelineLab', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-cost-ensemble" className="text-sm">
            {t('adminPlans.gate.allowCostEnsemble')}
          </label>
          <Switch
            id="plan-allow-cost-ensemble"
            checked={state.allowCostEnsemble}
            onCheckedChange={(next) => setField('allowCostEnsemble', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-role-pack" className="text-sm">
            {t('adminPlans.gate.allowRolePack')}
          </label>
          <Switch
            id="plan-allow-role-pack"
            checked={state.allowRolePack}
            onCheckedChange={(next) => setField('allowRolePack', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-image-generation" className="text-sm">
            {t('adminPlans.gate.allowImageGeneration')}
          </label>
          <Switch
            id="plan-allow-image-generation"
            checked={state.allowImageGeneration}
            onCheckedChange={(next) => setField('allowImageGeneration', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-helper-vision" className="text-sm">
            {t('adminPlans.gate.allowHelperVision')}
          </label>
          <Switch
            id="plan-allow-helper-vision"
            checked={state.allowHelperVision}
            onCheckedChange={(next) => setField('allowHelperVision', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-text-to-speech" className="text-sm">
            {t('adminPlans.gate.allowTextToSpeech')}
          </label>
          <Switch
            id="plan-allow-text-to-speech"
            checked={state.allowTextToSpeech}
            onCheckedChange={(next) => setField('allowTextToSpeech', next)}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="plan-allow-plugins" className="text-sm">
            {t('pluginsAccess.planGate.allowPlugins')}
          </label>
          <Switch
            id="plan-allow-plugins"
            checked={state.allowPlugins}
            onCheckedChange={(next) => setField('allowPlugins', next)}
          />
        </div>
      </div>

      {submitErrorMessage !== null ? (
        <p
          className="border-destructive/40 bg-destructive/10 text-destructive rounded-md border p-2 text-sm"
          role="alert"
        >
          {submitErrorMessage}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {t(resolvePlanSubmitLabelKey(isSubmitting, isEdit))}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
