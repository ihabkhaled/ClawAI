import { useSearchParams } from 'next/navigation';

import { DeepResearchAllowanceLine } from '@/components/research/deep/deep-research-allowance-line';
import { DeepResearchConsentDialog } from '@/components/research/deep/deep-research-consent-dialog';
import { DeepResearchDisclosureDialog } from '@/components/research/deep/deep-research-disclosure-dialog';
import { DeepResearchModelField } from '@/components/research/deep/deep-research-model-field';
import { DeepResearchVoiceStart } from '@/components/research/deep/deep-research-voice-start';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  DEEP_RESEARCH_BUDGET_QUERY_KEY,
  DEEP_RESEARCH_FOCUS_MAX,
  DEEP_RESEARCH_QUERIES_MIN,
  DEEP_RESEARCH_TOPIC_MAX,
} from '@/constants/deep-research.constants';
import type { DeepResearchStartCardProps } from '@/types/deep-research.types';
import { jobNeedsPayment } from '@/utilities/deep-research-allowance.utility';
import { budgetChoiceOf, budgetFromQuery } from '@/utilities/deep-research-budget.utility';
import { plannedQueriesOf } from '@/utilities/deep-research.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/** The start form, with what the job may spend and who pays shown before it starts. */
export function DeepResearchStartCard({
  t,
  locale,
  eligibility,
  allowance,
  form,
}: DeepResearchStartCardProps): React.ReactElement {
  const caps = eligibility.caps;
  // The billing card's pick: a starting value only, clamped to the server's range.
  const searchParams = useSearchParams();
  const startCaps = eligibility.startCaps ?? caps;
  // A job bought with a budget (the monthly jobs are used, or a budget was picked on the billing card) is paid
  // from credit: the "you are not charged money" line is for included jobs only.
  const pickedBudget = budgetFromQuery(searchParams.get(DEEP_RESEARCH_BUDGET_QUERY_KEY));
  const buying =
    allowance !== null &&
    allowance.budget !== null &&
    (pickedBudget !== null || jobNeedsPayment(allowance));
  const extraJob = buying && !jobNeedsPayment(allowance);
  return (
    <Card data-testid="deep-research-start">
      <CardHeader>
        <CardTitle>{t('deepResearch.form.title')}</CardTitle>
        <CardDescription>
          {t(buying ? 'deepResearchJobs.budget.who' : 'deepResearch.cost.who')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            form.submit();
          }}
        >
          <label htmlFor="deep-topic" className="flex flex-col gap-1 text-sm font-medium">
            {t('deepResearch.form.topic')}
            <Textarea
              id="deep-topic"
              name="deep-topic"
              rows={2}
              maxLength={DEEP_RESEARCH_TOPIC_MAX}
              dir={textFieldDirection(form.draft.topic)}
              value={form.draft.topic}
              placeholder={t('deepResearch.form.topicPlaceholder')}
              onChange={(event) => form.change({ topic: event.target.value })}
            />
          </label>
          {eligibility.disclosureCheck === true ? (
            <DeepResearchVoiceStart
              t={t}
              onTranscript={(words) =>
                form.change({
                  topic: `${form.draft.topic} ${words}`.trim().slice(0, DEEP_RESEARCH_TOPIC_MAX),
                })
              }
            />
          ) : null}
          <label htmlFor="deep-questions" className="flex flex-col gap-1 text-sm font-medium">
            {t('deepResearch.form.questions')}
            <Textarea
              id="deep-questions"
              name="deep-questions"
              rows={3}
              dir={textFieldDirection(form.draft.questions)}
              value={form.draft.questions}
              onChange={(event) => form.change({ questions: event.target.value })}
            />
            <span className="text-muted-foreground text-xs font-normal">
              {t('deepResearch.form.questionsHint')}
            </span>
          </label>
          {caps === null ? null : (
            <div className="flex flex-col gap-1">
              <label htmlFor="deep-max-queries" className="text-sm font-medium">
                {t('deepResearch.form.maxQueries', { max: caps.maxQueries })}
              </label>
              <Input
                id="deep-max-queries"
                name="deep-max-queries"
                type="number"
                dir="ltr"
                className="max-w-40"
                min={DEEP_RESEARCH_QUERIES_MIN}
                max={caps.maxQueries}
                placeholder={String((startCaps ?? caps).maxQueries)}
                value={form.draft.maxQueries}
                onChange={(event) => form.change({ maxQueries: event.target.value })}
              />
              <p className="text-muted-foreground text-xs">
                {t('deepResearch.cost.limits', {
                  queries: plannedQueriesOf(
                    form.draft.maxQueries,
                    (startCaps ?? caps).maxQueries,
                    caps.maxQueries,
                  ),
                  pages: (startCaps ?? caps).maxPages,
                  minutes: (startCaps ?? caps).maxMinutes,
                })}
              </p>
              {/* A bought job is bounded by the budget picked for it. No amount: customers are sent none. */}
              {buying ? null : (
                <p className="text-muted-foreground text-xs" data-testid="deep-spend-stop">
                  {t('deepResearch.cost.spendStop')}
                </p>
              )}
              {allowance === null ? null : (
                <DeepResearchAllowanceLine t={t} allowance={allowance} locale={locale} />
              )}
            </div>
          )}
          <DeepResearchModelField
            t={t}
            model={form.draft.model}
            onPick={(model) => form.change({ model })}
          />
          <label htmlFor="deep-focus" className="flex flex-col gap-1 text-sm font-medium">
            {t('deepResearchJobs.form.focus')}
            <Textarea
              id="deep-focus"
              name="deep-focus"
              rows={2}
              maxLength={DEEP_RESEARCH_FOCUS_MAX}
              dir={textFieldDirection(form.draft.focus)}
              value={form.draft.focus}
              placeholder={t('deepResearchJobs.form.focusPlaceholder')}
              onChange={(event) => form.change({ focus: event.target.value })}
            />
            <span className="text-muted-foreground text-xs font-normal">
              {t('deepResearchJobs.form.focusHint')}
            </span>
          </label>
          {form.errorKey === null ? null : (
            <p role="alert" className="text-destructive text-sm" data-testid="deep-start-error">
              {t(form.errorKey)}
            </p>
          )}
          <Button
            type="submit"
            data-testid="deep-start-submit"
            className="self-start"
            disabled={!form.canSubmit}
          >
            {form.isStarting ? t('deepResearch.form.starting') : t('deepResearch.form.start')}
          </Button>
        </form>
        <DeepResearchDisclosureDialog t={t} locale={locale} disclosure={form.disclosure} />
        <DeepResearchConsentDialog
          t={t}
          locale={locale}
          open={form.consentOpen}
          extraJob={extraJob}
          budget={
            allowance === null
              ? null
              : budgetChoiceOf(
                  allowance.budget,
                  allowance.creditAvailableMicroUsd,
                  budgetFromQuery(searchParams.get(DEEP_RESEARCH_BUDGET_QUERY_KEY)),
                )
          }
          price={allowance === null ? '' : formatEstimatedUsd(allowance.priceMicroUsd, locale)}
          isStarting={form.isStarting}
          onConfirm={form.confirmPaid}
          onClose={form.dismissConsent}
          options={form.options}
        />
      </CardContent>
    </Card>
  );
}
