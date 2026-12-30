import type { ClawEffortProfile, ContextSaveMode } from '@claw/shared-types';
import type { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { ResearchEvidenceBundle } from './research.types';
import type { ResearchTranscript } from './research-transcript.types';
import type { MessageQuote } from './message-quote.types';
import type { QuestionAnswersRecord } from './question-set.types';
import type { PluginRef } from './plugin-tools.types';
import type { StoredMediaLink } from './media-link-turn.types';

/**
 * Shape of the ChatMessage.metadata JSON field for USER-role messages.
 * ASSISTANT messages have a different metadata shape (provenance, routing,
 * etc.) handled elsewhere — this type is only for the user-facing payload.
 */
export type UserMessageMetadata = {
  /** Sent as the answer to our archive password question: never routed, researched or remembered. */
  answersArchivePassword?: boolean;
  clientIntent?: string;
  /**
   * Runtime V2 start only: untrusted workspace text the client supplied next to the prompt. Never part of the
   * message content and never an instruction; the run's model turns carry it as fenced data.
   */
  workspaceContext?: string;
  /** Runtime V2 start only: the run may use read tools only. Absent means unrestricted; never stored as false. */
  readOnly?: true;
  /** Runtime V2 start only: a plain question, which gets what a chat turn gets. */
  chatTurn?: true;
  /** The thread of the run that started this one (a sub-agent); its connected-app hold applies here too. */
  parentThreadId?: string;
  approvalCards?: true;
  /** Runtime V2 start only: the model effort the user chose. Absent means none was chosen. */
  effortProfile?: ClawEffortProfile;
  /** Runtime V2 start only: the client asks before changes, so links and large files may be read for the run. */
  outsideReading?: true;
  /** Notes of the parts of the run's oversized attachments, by file id. Written by the server only. */
  runtimeFileNotes?: Record<string, string>;
  /** The language the app was shown in when this was sent; the answer uses it when the words show none. */
  appLanguage?: string;
  fileIds?: string[];
  /** File id of the PNG alpha mask drawn for an image edit (transparent = edit here). */
  maskFileId?: string;
  modelDisplayName?: string;
  /** ASK proposes a save and waits for confirmation; AUTO saves at once (ADR-168). */
  contextSaveMode?: ContextSaveMode;
  /** Selections from earlier messages this turn replies to (Batch 2). */
  quotes?: MessageQuote[];
  /** The checked answers to an earlier `questions` block; `content` holds them as text. */
  questionAnswers?: QuestionAnswersRecord;
  /** Plugins the user @mentioned (chips). Read back by `readPluginRefs`. */
  pluginRefs?: PluginRef[];
  /** True when the client that sent the message can show a connect or approval card (read back by `readPlatformCards`). */
  platformCards?: boolean;
  /** The research mode the user sent; a promised search runs only when it is not NONE (ADR-227). */
  researchMode?: ResearchMode;
  /** The search provider the user chose; a search a model asks for later in the turn uses it too. */
  researchProviderId?: string;
  research?: {
    runId: string;
    mode: string;
    bundle: ResearchEvidenceBundle | Record<string, never>;
  };
  // Lightweight enricher transcript persisted alongside the heavy research
  // bundle. Mirrors the structured shape the FE renders for "used N web
  // sources". Distinct from `research.bundle` (full EvidenceBundle) — the
  // transcript is the flat source list with per-run latency + warnings.
  researchTranscript?: ResearchTranscript;
  /** Platform links of this turn, already read (ADR-271). Present (maybe empty) once link work ran. */
  mediaLinks?: StoredMediaLink[];
};
/** The latest user turn's text and attached file ids (image edit-intent check). */
export type AttachmentTurn = {
  text: string;
  fileIds: string[];
  hasMask: boolean;
};
