import type { ComposerEffort } from '@/enums/composer-effort.enum';

export type ComposerEffortStore = {
  /** Null until the user picks: shown as Instant, which the server applies by itself when nothing is sent. */
  effort: ComposerEffort | null;
  setEffort: (effort: ComposerEffort) => void;
};

/** What an answer says when its model lacks the picked level; `applied` null = no effort setting at all. */
export type EffortNotice = {
  requested: string;
  applied: string | null;
};

export type EffortNoticeLineProps = {
  /** Any answer's metadata; only its `effortNotice` entry is read. */
  metadata: object | null | undefined;
};

/** The model the composer's picker is on; absent for Auto, Compare and the labs. */
export type EffortModel = {
  provider: string;
  model: string;
};

/** The server's answer: is the choice on, and which levels this model takes. */
export type EffortOptions = {
  enabled: boolean;
  levels: string[];
  /** With one model picked: the level each pick really sends to it; null = none is sent. */
  applied?: Record<string, string | null>;
  /** With one model picked: the level sent when nothing is picked. */
  defaultLevel?: string | null;
};

/** The composer's effort chip: the level's name and its accessible label. */
export type UseComposerEffortChipReturn = {
  level: string;
  label: string;
};

export type ComposerEffortPanelProps = {
  effortModel?: EffortModel | null;
};
