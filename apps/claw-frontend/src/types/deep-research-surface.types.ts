import type { ModelSelection } from '@/types/component.types';
import type {
  DeepResearchGateDialogProps,
  DeepResearchSendSubject,
} from '@/types/deep-research-chat.types';
import type { DeepResearchSurfaceFields, ResearchOptions } from '@/types/research.types';

/**
 * Answer of every surface when it started a Deep research job: the usual accepted shape plus this flag.
 * The user message and the progress card are already in the thread; the models answer when the sources are ready.
 */
export type DeepResearchAcceptedFlag = {
  deepResearch?: boolean;
  /** A file was asked for itself (ADR-315): the reply is already in the thread. */
  fileAnswer?: boolean;
};

/** The accepted answer a surface hands to `handOver`. */
export type DeepResearchAcceptedAnswer = DeepResearchAcceptedFlag & { threadId: string };

/** The actual send of a surface, called once the guard let it through, with the Deep research extras. */
export type DeepResearchSurfaceRun = (extra: DeepResearchSurfaceFields) => void;

/** The model the guard checks: only its ids matter (the server answers about that model). */
export type DeepResearchModelTarget = {
  provider: ModelSelection['provider'];
  model: ModelSelection['model'];
};

export type UseDeepResearchSurfaceSendParams = {
  /** The first model the surface will use; null when it auto-picks. */
  selectedModel: DeepResearchModelTarget | null;
  /** The other models the surface will run (Compare lanes, chain steps, consensus models); the check covers all. */
  moreModels?: DeepResearchModelTarget[];
  research: ResearchOptions;
  /** Puts a redacted focus back in the research options. */
  onFocusRedacted?: (focus: string) => void;
};

export type UseDeepResearchSurfaceSendReturn = {
  /** Spread into `DeepResearchGateDialogLazy`; rendered once per page. */
  deepResearchGate: DeepResearchGateDialogProps;
  /**
   * Runs `run` now (not Deep research) or after the guard (warnings, paid confirmation). Returns true when the
   * send went out at once; false when it waits for the box or was ignored as a repeat press.
   */
  guardedSend: (run: DeepResearchSurfaceRun, subject: DeepResearchSendSubject) => boolean;
};

export type UseDeepResearchHandoverReturn = {
  /** True when the answer was a Deep research start and the thread page was opened; false: carry on as usual. */
  handOver: (answer: DeepResearchAcceptedAnswer) => boolean;
  /** The toast of a failed send: a Deep research refusal in the words chat uses, anything else as before. */
  reportSendError: (error: unknown, fallback: string) => void;
  /** For a page that already draws its own failure state: toast only a Deep research refusal, nothing else. */
  reportRefusal: (error: unknown) => void;
};
