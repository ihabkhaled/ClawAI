import type { HarnessStageText } from '@/enums/harness-stage-text.enum';

/** The `harnessStage` dictionary group in one locale: every {@link HarnessStageText} has its words. */
export type HarnessStageLocaleTranslation = Record<HarnessStageText, string>;

/** The parts of a progress stage the harness panel words: its id, the server's English label and detail, who acts. */
export type HarnessStageInput = {
  id: string;
  label: string;
  detail?: string;
  actorName?: string;
};

/** One detail line of a stage: the dictionary key, and the server's English sentence it stands for. */
export type HarnessStageDetailRule = {
  key: HarnessStageText;
  /** The server's sentence; named groups become the `{placeholders}`. Absent: the detail is always this text. */
  pattern?: RegExp;
  /** More sentences joined after the main one, each shown only when its named group was in the server's text. */
  extra?: ReadonlyArray<{ key: HarnessStageText; group: string }>;
};

/**
 * How one server stage is shown in the app language. `id` finds the family of stages; `label` tells apart
 * stages that share an id (dispatched and returned) and carries the counts the server only puts in its words.
 */
export type HarnessStageRule = {
  id?: RegExp;
  label?: RegExp;
  labelKey: HarnessStageText;
  details?: ReadonlyArray<HarnessStageDetailRule>;
};

/** A stage's words after the lookup. `label` is `null` when no rule knows the stage (show the server's text). */
export type ResolvedHarnessStage = {
  label: string | null;
  detail: string | undefined;
  actorName: string | undefined;
};

/** A stage's words ready to show: the app language where the page knows the stage, the server's text otherwise. */
export type ShownHarnessStage = {
  label: string;
  detail: string | undefined;
  actorName: string | undefined;
};
