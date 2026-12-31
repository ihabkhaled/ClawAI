'use client';

import { ChevronDown, ChevronUp, Send } from 'lucide-react';

import { QuestionPanelItem } from '@/components/chat/questions/question-panel-item';
import { QuestionVoiceButton } from '@/components/chat/questions/question-voice-button';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useQuestionPanel } from '@/hooks/chat/use-question-panel';
import { useTranslation } from '@/lib/i18n';
import type { QuestionPanelFormProps } from '@/types/question-set.types';
import { emptyQuestionDraft } from '@/utilities/question-set.utility';

export function QuestionPanelForm({
  openSet,
  isBusy,
  onSubmit,
}: QuestionPanelFormProps): React.ReactElement {
  const panel = useQuestionPanel(openSet, isBusy, onSubmit);
  const { t } = useTranslation();
  const { set } = openSet;

  return (
    <form
      onSubmit={panel.submit}
      aria-label={t('chatQuestions.title')}
      data-testid="question-panel"
      className="border-border/60 bg-card shadow-soft flex shrink-0 flex-col gap-2 rounded-2xl border p-2 sm:p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t('chatQuestions.title')}</h2>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={!panel.isHidden}
          onClick={panel.toggleHidden}
        >
          {panel.isHidden ? (
            <ChevronUp className="me-1 h-4 w-4" />
          ) : (
            <ChevronDown className="me-1 h-4 w-4" />
          )}
          {panel.isHidden ? t('chatQuestions.show') : t('chatQuestions.hide')}
        </Button>
      </div>
      {panel.isHidden ? null : (
        <>
          <div className="flex max-h-[35dvh] flex-col gap-3 overflow-y-auto p-1">
            {set.items.map((item) => (
              <QuestionPanelItem
                key={item.id}
                item={item}
                draft={panel.drafts[item.id] ?? emptyQuestionDraft()}
                otherMaxChars={set.otherMaxChars}
                disabled={isBusy}
                recommendedLabel={t('chatQuestions.recommended')}
                hintLabel={
                  item.multi ? t('chatQuestions.chooseMany') : t('chatQuestions.chooseOne')
                }
                otherLabel={t('chatQuestions.otherLabel')}
                otherPlaceholder={t('chatQuestions.otherPlaceholder')}
                onToggle={panel.toggle}
                onOtherChange={panel.setOther}
                voiceLabel={t('chatQuestions.voiceAnswer')}
                onVoice={panel.appendOther}
                onVoicePending={panel.holdSend}
              />
            ))}
            <Textarea
              value={panel.note}
              dir="auto"
              rows={2}
              disabled={isBusy}
              maxLength={set.otherMaxChars}
              placeholder={t('chatQuestions.noteLabel')}
              aria-label={t('chatQuestions.noteLabel')}
              onChange={(event) => panel.setNote(event.target.value)}
            />
            <QuestionVoiceButton
              label={t('chatQuestions.voiceAll')}
              disabled={isBusy}
              onTranscript={panel.appendNote}
              onPending={panel.holdSend}
            />
          </div>
          <Button type="submit" size="sm" className="self-end" disabled={!panel.canSend}>
            <Send className="me-1 h-4 w-4 rtl:-scale-x-100" />
            {t('chatQuestions.send')}
          </Button>
        </>
      )}
    </form>
  );
}
