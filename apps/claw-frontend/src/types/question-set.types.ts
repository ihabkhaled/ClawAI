import type { FormEvent } from 'react';
import type { z } from 'zod';

import type { questionsBlockSchema } from '@/lib/validation/question-set.schema';
import type { MessageCitation } from '@/types/chat.types';

export type QuestionSetBlock = z.infer<typeof questionsBlockSchema>;
export type QuestionItem = QuestionSetBlock['items'][number];
export type QuestionOptionItem = QuestionItem['options'][number];

/** The question set of one answer, with the words the model wrote before it. */
export type QuestionSetView = {
  setId: string;
  intro: string;
  items: QuestionItem[];
  otherMaxChars: number;
};

/** The set the user can still answer: the one on the latest answer of the thread. */
export type OpenQuestionSet = {
  messageId: string;
  set: QuestionSetView;
};

/** What the user has chosen or typed for one question, before sending. */
export type QuestionDraft = {
  optionIds: string[];
  otherText: string;
};

export type QuestionDrafts = Record<string, QuestionDraft>;

/** The `questionAnswers` field of a send; the server writes the message text from it. */
export type QuestionAnswersRequest = {
  sourceMessageId: string;
  answers: { questionId: string; optionIds: string[]; otherText?: string }[];
  note?: string;
};

export type QuestionPanelProps = {
  openSet: OpenQuestionSet | null;
  isBusy: boolean;
  onSubmit: (request: QuestionAnswersRequest) => void;
};

export type QuestionPanelFormProps = {
  openSet: OpenQuestionSet;
  isBusy: boolean;
  onSubmit: (request: QuestionAnswersRequest) => void;
};

export type QuestionPanelItemProps = {
  item: QuestionItem;
  draft: QuestionDraft;
  otherMaxChars: number;
  disabled: boolean;
  recommendedLabel: string;
  hintLabel: string;
  otherLabel: string;
  otherPlaceholder: string;
  onToggle: (item: QuestionItem, optionId: string) => void;
  onOtherChange: (item: QuestionItem, text: string) => void;
};

export type QuestionsBlockViewProps = {
  set: QuestionSetView;
  citations?: readonly MessageCitation[];
};

export type UseQuestionPanelReturn = {
  drafts: QuestionDrafts;
  note: string;
  isHidden: boolean;
  canSend: boolean;
  toggle: (item: QuestionItem, optionId: string) => void;
  setOther: (item: QuestionItem, text: string) => void;
  setNote: (text: string) => void;
  toggleHidden: () => void;
  submit: (event: FormEvent<HTMLFormElement>) => void;
};

export type QuestionPanelTranslation = {
  title: string;
  recommended: string;
  chooseOne: string;
  chooseMany: string;
  otherLabel: string;
  otherPlaceholder: string;
  noteLabel: string;
  send: string;
  hide: string;
  show: string;
  preparing: string;
};
