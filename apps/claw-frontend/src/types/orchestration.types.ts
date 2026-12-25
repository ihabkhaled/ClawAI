import type { LucideIcon } from 'lucide-react';

import type { OrchestrationStageStatus } from '@/enums/orchestration-stage-status.enum';
import type { TranslateFunction } from '@/types/i18n.types';

import type { ModelSelection } from './component.types';
import type { UseOrchestrationComposerReturn } from './hook.types';
import type { NarrationEntry } from './narration.types';

// One row in the OrchestrationStageTimeline. Per-page hooks (e.g.
// useConsensusPoll, useEscalationPoll, useRepairPoll …) project their
// own SSE / poll-derived progress into an array of these.
//
// `id` is the React key — must be stable across re-renders so the list
// can flicker-free swap status without losing focus.
//
// `detail` is an optional second line (e.g. "Score: 0.87" or
// "candidate 2/5") rendered under the label in `text-muted-foreground`.
//
// `actorName` is the small chip on the right (e.g. "anthropic/sonnet"
// or "Synthesizer") — the per-model badge during execution.
export type OrchestrationStage = {
  id: string;
  label: string;
  status: OrchestrationStageStatus;
  detail?: string;
  actorName?: string;
};

// Return shape of `useOrchestrationStages(threadId, isActive)`. The host
// page reads `stages` straight into <OrchestrationPageShell>'s `stages`
// prop, surfaces `errorMessage` to the shell's Alert variant, and gates
// the loading-vs-progress swap with `hasProgress`. `reset()` is exposed
// so controller hooks can clear residual progress from a previous run
// before triggering the next mutation.
export type UseOrchestrationStagesResult = {
  stages: OrchestrationStage[];
  hasProgress: boolean;
  errorMessage: string | null;
  reset: () => void;
  /**
   * The run's work log from the same stream (NARRATION frames): "Reading all 12 parts of x.txt",
   * "The answer is long — writing part 2". Cleared with the stages.
   */
  narration: NarrationEntry[];
};

/** `useBestOfNStream`: the Best-of-N stage timeline, its stream error and the run's work log. */
export type UseBestOfNStreamResult = {
  stages: OrchestrationStage[];
  hasProgress: boolean;
  streamError: string | null;
  narration: NarrationEntry[];
};

export type OrchestrationStageTimelineProps = {
  stages: OrchestrationStage[];
  className?: string;
  // Mobile breakpoint behaviour. When true (default), rows collapse to a
  // compact icon-only column under 480px. Set to false on pages that
  // already manage their own responsive container.
  collapseOnMobile?: boolean;
  t: TranslateFunction;
};

// Gradient hero rendered at the top of every orchestration lab page.
// Renders the icon inside a rounded brand-gradient tile, the title as
// the page H1, and the description as a single line of muted copy.
// `badge` is an optional React node (typically a <Badge />) rendered
// to the right of the title — used for plan gating / mode hints.
export type OrchestrationPageHeaderProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  badge?: React.ReactNode;
  className?: string;
};

// Goal + benefit bullets shown in a lab's empty state (before the user's
// first submission) so a first-time visitor understands what the page is
// for and when to reach for it, rather than an empty prompt box with no
// context beyond the one-line header description.
export type OrchestrationLabInfoProps = {
  goal: string;
  benefits: string[];
  t: TranslateFunction;
};

// Single-model picker rendered above every orchestration prompt input.
// Wraps the same local-Ollama dropdown the advanced module selector uses
// but ENFORCES a non-null selection — there is no AUTO entry. The
// `value` may be `null` to represent "nothing picked yet" but a real
// selection is required before submit. Validation is the host page's
// responsibility (it disables the submit button when `value === null`).
export type OrchestrationSingleModelSelectProps = {
  value: ModelSelection | null;
  onChange: (selection: ModelSelection | null) => void;
  disabled?: boolean;
  label?: string;
  // i18n key namespace override — defaults to `advancedModelSelector.*` so
  // the labels read identically to the existing module selector. Set this
  // when an orchestration page wants its own bespoke phrasing.
  placeholderLabel?: string;
  loadingLabel?: string;
  emptyLabel?: string;
  helperLabel?: string;
  t: TranslateFunction;
};

// Composition contract for the shared <OrchestrationPageShell />.
// Every orchestration lab page renders ONE of these and threads the
// per-mode pieces in through render-prop slots.
//
// Layout (desktop ≥ md):
//   ┌──────────────────────── header ───────────────────────────┐
//   │ icon  title           [badge]                              │
//   │ description                                                │
//   ├────────────────────┬───────────────────────────────────────┤
//   │  inputColumn       │  output column                        │
//   │   • model select   │  ├─ progress (when isPending+hasProg) │
//   │   • prompt area    │  ├─ skeleton  (when isPending+!prog)  │
//   │   • per-mode slot  │  ├─ result    (when result)           │
//   │                    │  ├─ alert     (when errorMessage)     │
//   │   submit button    │  └─ empty     (otherwise)             │
//   └────────────────────┴───────────────────────────────────────┘
//
// On mobile the two columns stack (inputColumn first, then output).
//
// Container is `flex h-full min-h-0 flex-col`; the body uses
// `overflow-y-auto` so long results scroll inside the page instead of
// pushing the parent layout.
export type OrchestrationPageShellProps = {
  /** The run's thread, null before the server has made one. Scopes the connect and approval cards. */
  conversationId: string | null;
  // ─── Header ────────────────────────────────────────────────
  headerIcon: LucideIcon;
  headerTitle: string;
  headerDescription: string;
  headerBadge?: React.ReactNode;

  // ─── Single-model picker ───────────────────────────────────
  /**
   * Attachment state, when this lab accepts files.
   *
   * Optional so the shell stays usable without it, but every lab page passes
   * one: the reason nine of the ten modes had no attachments was that adding
   * them meant editing nine pages, so nobody did.
   */
  composer?: UseOrchestrationComposerReturn;
  selectedModel: ModelSelection | null;
  onModelChange: (selection: ModelSelection | null) => void;

  // ─── Prompt + per-mode extra fields ────────────────────────
  prompt: string;
  onPromptChange: (next: string) => void;
  promptPlaceholder?: string;
  promptLabel?: string;
  // Extra controls rendered between the prompt textarea and the submit
  // button. Each page surfaces its own per-mode fields here (repair
  // type checkboxes, sub-task count, escalation chain builder, etc.).
  extraFieldsSlot?: React.ReactNode;

  // ─── Submit ─────────────────────────────────────────────────
  onSubmit: () => void;
  submitLabel: string;
  // When true, the submit button is force-disabled in addition to the
  // shell's own model+prompt validity gate. Host pages set this while
  // their own per-mode validation fails (e.g. zero repair types ticked).
  isSubmitDisabled?: boolean;

  // ─── Run state ─────────────────────────────────────────────
  isPending: boolean;
  // True iff at least one progress stage has arrived. Drives whether
  // the loading skeleton or the live progress panel is shown.
  hasProgress: boolean;
  stages: OrchestrationStage[];
  /**
   * The run's work log (long files read in parts, long answers continued), shown as the same
   * collapsible log chat shows: open while the run is pending, collapsed once the result is in.
   */
  narration?: readonly NarrationEntry[];

  // ─── Output ─────────────────────────────────────────────────
  // Pure render. Shown when not pending and the per-page result is
  // ready. Slot ownership: the host page renders its own result card
  // (RepairResultCard, ConsensusSynthesisCard, etc.) and passes it in.
  resultSlot?: React.ReactNode;
  // Pure render. Shown when nothing has ever been submitted yet. Host
  // pages typically pass an <EmptyState icon=… title=… description=… />.
  emptySlot?: React.ReactNode;

  // ─── Error ─────────────────────────────────────────────────
  errorMessage?: string | null;

  // ─── i18n ──────────────────────────────────────────────────
  t: TranslateFunction;

  className?: string;
};
