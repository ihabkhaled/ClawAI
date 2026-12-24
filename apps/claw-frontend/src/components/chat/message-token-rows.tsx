import { useTranslation } from '@/lib/i18n';
import type { MessageTokenRowsProps, TokenRowProps } from '@/types';

function TokenRow({ label, value }: TokenRowProps) {
  const { locale } = useTranslation();
  return (
    <div>
      <span className="text-muted-foreground">{label}: </span>
      <span>{value.toLocaleString(locale)}</span>
    </div>
  );
}

/**
 * The token rows of the message details.
 *
 * A coding-agent answer carries the LAST model call's counts on the message and
 * the whole run's totals beside them. With totals the rows say which is which
 * (the whole request, then the last step, which is what the model's window held);
 * without them (an ordinary answer, a one-step run, a message from before totals)
 * the two plain rows are exactly what they always were.
 */
export function MessageTokenRows({ inputTokens, outputTokens, totals }: MessageTokenRowsProps) {
  const { t } = useTranslation();
  const hasTotals = totals !== null;

  return (
    <>
      {hasTotals ? (
        <>
          <TokenRow label={t('chat.provenanceRunInputTokens')} value={totals.inputTokens} />
          <TokenRow label={t('chat.provenanceRunOutputTokens')} value={totals.outputTokens} />
          <TokenRow label={t('chat.provenanceRunSteps')} value={totals.steps} />
        </>
      ) : null}
      {inputTokens !== null ? (
        <TokenRow
          label={t(hasTotals ? 'chat.provenanceLastStepInputTokens' : 'chat.provenanceInputTokens')}
          value={inputTokens}
        />
      ) : null}
      {outputTokens !== null ? (
        <TokenRow
          label={t(
            hasTotals ? 'chat.provenanceLastStepOutputTokens' : 'chat.provenanceOutputTokens',
          )}
          value={outputTokens}
        />
      ) : null}
      {hasTotals ? (
        <div className="text-muted-foreground col-span-2">{t('chat.provenanceRunNote')}</div>
      ) : null}
    </>
  );
}
