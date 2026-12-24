import type {
  DecisionNoAnswerReason,
  DecisionOutcomeStatus,
  DecisionQuestionKind,
} from './media-judge.enums';

export type DecisionConnectorConfig = { baseUrl: string; apiKey: string };

export type DecisionLimits = {
  timeoutMs: number;
  maxInputBytes: number;
  maxQuestions: number;
  microUsdPerMillionInputTokens: number | null;
  model?: string;
};

export type DecisionInput =
  { kind: 'text'; text: string } | { kind: 'image'; bytes: Buffer; mimeType: string };

export type DecisionQuestion =
  | { key: string; kind: DecisionQuestionKind.YES_NO; instructions: string }
  | {
      key: string;
      kind: DecisionQuestionKind.CHOICE;
      instructions: string;
      options: Readonly<Record<string, string>>;
    }
  | {
      key: string;
      kind: DecisionQuestionKind.SCORE;
      instructions: string;
      levels: readonly string[];
    };

export type DecisionAnswer =
  | { key: string; kind: DecisionQuestionKind.YES_NO; yes: number; confidence: number }
  | {
      key: string;
      kind: DecisionQuestionKind.CHOICE;
      choice: string;
      probabilities: Readonly<Record<string, number>>;
      confidence: number;
    }
  | { key: string; kind: DecisionQuestionKind.SCORE; score: number; confidence: number };

export type DecisionCost = {
  inputTokens: number;
  costMicroUsd: number | null;
};

export type DecisionOutcome =
  | {
      status: DecisionOutcomeStatus.ANSWERED;
      answers: readonly DecisionAnswer[];
      cost: DecisionCost;
    }
  | { status: DecisionOutcomeStatus.NO_ANSWER; reason: DecisionNoAnswerReason };

export type DecisionWireQuestion = {
  type: string;
  instructions: string;
  criteria?: Readonly<Record<string, string>> | readonly string[];
};

export type DecisionWireContent =
  { type: 'text'; text: string } | { type: 'image'; data: string; mime_type: string };

export type DecisionWireRequest = {
  model: string;
  input: DecisionWireContent[];
  questions: Record<string, DecisionWireQuestion>;
};

export type DecisionWireAnswer = {
  type?: string;
  noul?: number;
  choice?: string;
  score?: number;
  probabilities?: Record<string, number>;
  confidence?: number;
};

export type DecisionWireResponse = {
  answers?: Record<string, DecisionWireAnswer>;
  usage?: { total_input_tokens?: number };
};
