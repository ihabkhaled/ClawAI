'use client';

import { useState } from 'react';

import type {
  OpenQuestionSet,
  QuestionAnswersRequest,
  QuestionDrafts,
  QuestionItem,
  UseQuestionPanelReturn,
} from '@/types/question-set.types';
import {
  buildQuestionAnswers,
  emptyQuestionDraft,
  toggleQuestionOption,
  typeQuestionAnswer,
} from '@/utilities/question-set.utility';

/**
 * What the user is choosing in the questions panel. The panel is keyed by the set, so a new set starts
 * empty; a refused send keeps everything, so it can be sent again.
 */
export function useQuestionPanel(
  openSet: OpenQuestionSet,
  isBusy: boolean,
  onSubmit: (request: QuestionAnswersRequest) => void,
): UseQuestionPanelReturn {
  const [drafts, setDrafts] = useState<QuestionDrafts>({});
  const [note, setNote] = useState('');
  const [isHidden, setIsHidden] = useState(false);
  const request = buildQuestionAnswers(openSet, drafts, note);

  return {
    drafts,
    note,
    isHidden,
    canSend: request !== null && !isBusy,
    toggle: (item: QuestionItem, optionId: string) =>
      setDrafts((current) => ({
        ...current,
        [item.id]: toggleQuestionOption(item, current[item.id] ?? emptyQuestionDraft(), optionId),
      })),
    setOther: (item: QuestionItem, text: string) =>
      setDrafts((current) => ({
        ...current,
        [item.id]: typeQuestionAnswer(item, current[item.id] ?? emptyQuestionDraft(), text),
      })),
    setNote,
    toggleHidden: () => setIsHidden((current) => !current),
    submit: (event) => {
      event.preventDefault();
      if (request !== null && !isBusy) {
        onSubmit(request);
      }
    },
  };
}
