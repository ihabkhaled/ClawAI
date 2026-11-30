import type { ThreadPublicationType } from '@claw/shared-types';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import type { FormEvent, RefObject } from 'react';

import type { Locale } from '@/enums/locale.enum';
import type { ThreadChangeAcceptMode } from '@/enums/thread-change-accept-mode.enum';
import type { ThreadPublicationChangeRequestStatus } from '@/enums/thread-publication-change-request-status.enum';
import type { ThreadPublicationCommunityAction } from '@/enums/thread-publication-community-action.enum';
import type { ThreadPublicationExportFormat } from '@/enums/thread-publication-export-format.enum';
import type { ThreadPublicationReaction } from '@/enums/thread-publication-reaction.enum';
import type { ThreadPublicationReportReason } from '@/enums/thread-publication-report-reason.enum';
import type { ThreadPublicationStatus } from '@/enums/thread-publication-status.enum';
import type { ThreadRevisionField } from '@/enums/thread-revision-field.enum';
import type { ThreadSafetyAction } from '@/enums/thread-safety-action.enum';
import type { ThreadSafetyFindingKind } from '@/enums/thread-safety-finding-kind.enum';
import type { ModelSelection } from '@/types/component.types';
import type { FeatureAccessView } from '@/types/feature-access.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ThreadAuthor,
  ThreadCommentNode,
  ThreadCommentsFeed,
} from '@/types/thread-community.types';
import type { ThreadExportFile } from '@/types/thread-export.types';
import type { ThreadErrorMessage } from '@/types/thread-generation-progress.types';
import type { ThreadModelAvailabilityIndex } from '@/types/thread-recommended-team.types';
import type { ThreadRevisionRequest } from '@/utilities/thread-revision-request.utility';

export type OwnedThreadPublication = {
  id: string;
  status: ThreadPublicationStatus;
  title: string | null;
  slug: string;
  updatedAt: string;
  /** Reader suggestions waiting for the owner's answer. */
  pendingChangeRequests: number;
};

/** What the sensitive-details scan flagged in the newest text (secrets and cards are masked). */
export type ThreadSafetyBlock = {
  reasons: string[];
  findings: Array<{
    reason: string;
    kind: ThreadSafetyFindingKind;
    excerpt: string;
    consentable?: boolean;
  }>;
  /** What the owner can do about it; absent from older responses. */
  canRedact?: boolean;
  canConsent?: boolean;
};

export type ThreadSafetyBlockNoticeProps = { publicationId: string; block: ThreadSafetyBlock };

export type ThreadSafetyResolutionRequest = {
  action: ThreadSafetyAction;
  /** Sent with a consent only: the author's explicit confirmation. */
  acknowledged?: true;
  capMicroUsd: number;
  idempotencyKey: string;
  correlationId: string;
};

export type ThreadSafetyResolutionResult = {
  revisionId: string;
  status: string;
  reviewJobId: string | null;
};

export type ThreadGenerationState = {
  publicationId: string;
  publicationStatus: string;
  /** Owner-state flags from the Threads API; older responses omit them. */
  canPublish?: boolean;
  canRepublish?: boolean;
  /** Set when the newest revision was blocked by the scan; absent from older responses. */
  safetyBlock?: ThreadSafetyBlock | null;
  /** An edit whose review is still running; absent from older responses. */
  pendingRevisionId?: string | null;
  jobId: string;
  status: string;
  stage: string;
  round: number;
  safeErrorCode: string | null;
  review?: { authorAgreementPercent?: number } | null;
  draft: {
    markdown: string;
    citations: Array<{ evidenceId: string; url: string }>;
    judgeScore: number;
    criticScore: number;
  } | null;
};

export type ThreadRevisionReviewState = {
  revisionId: string;
  status: string;
  ready: boolean;
  reasons: string[];
};

export type ThreadRevisionRequestResult = {
  revisionId: string;
  status: string;
  reviewJobId: string | null;
  reasons: string[];
};

export type ThreadPublicationExport = {
  format: ThreadPublicationExportFormat;
  content: string | { title: string; markdown: string; citations: Array<{ url: string }> };
};

/** Who suggested a change; null when the account is gone. */
export type ThreadChangeRequester = { displayName: string; username: string };

export type ThreadPublicationChangeRequest = {
  id: string;
  suggestion: string;
  status: ThreadPublicationChangeRequestStatus;
  ownerResponse: string | null;
  acceptedRevisionId: string | null;
  createdAt: string;
  requester: ThreadChangeRequester | null;
};

/** One of the signed-in person's own suggestions, with the Thread it is about. */
export type ThreadMyChangeRequest = {
  id: string;
  suggestion: string;
  status: ThreadPublicationChangeRequestStatus;
  ownerResponse: string | null;
  createdAt: string;
  updatedAt: string;
  thread: { slug: string; title: string; isPublic: boolean };
};

/** Who the viewer of a public Thread is to it; only an owner learns the id and the count. */
export type ThreadViewerOwnership =
  { isOwner: false } | { isOwner: true; publicationId: string; pendingChangeRequests: number };

export type ResolveThreadPublicationChangeRequest =
  | { status: ThreadPublicationChangeRequestStatus.Rejected; ownerResponse?: string }
  | {
      status: ThreadPublicationChangeRequestStatus.Accepted;
      ownerResponse?: string;
      /** Left out when the owner will edit the article themselves. */
      revision?: ThreadRevisionRequest;
    };

export type ThreadPublicationChangeRequestResolution = {
  resolved: true;
  edit: ThreadRevisionRequestResult | null;
  /** True when the request had already been answered: the stored decision came back and the first reply was kept. */
  unchanged?: boolean;
};

/** The suggestion the owner is applying by hand, shown beside the editor. */
export type ThreadEditorSuggestion = { id: string; suggestion: string };

export type ThreadSuggestionClamp = {
  visibleText: string;
  isLong: boolean;
  expanded: boolean;
  toggle: () => void;
};

export type ThreadChangeRequestSuggestionTextProps = { text: string };

export type ThreadEditorSuggestionCardProps = {
  suggestion: ThreadEditorSuggestion;
  onDismiss: () => void;
};

export type PublicThreadPublication = {
  slug: string;
  title: string;
  contentLocale: Locale;
  publicationType: ThreadPublicationType;
  content: { markdown: string; citations: Array<{ url: string }> };
  publishedAt: string;
  viewCount: number;
  readerCount: number;
  /** True when the owner accepted evidence gaps and the article states them (ADR-194). */
  gapsDisclosed?: boolean;
  /** Who published it; null for a Thread published before names were shown. */
  owner?: ThreadAuthor | null;
  /** The language it was written in; `contentLocale` is the language being shown (ADR-217). */
  sourceLocale?: Locale;
  /** True when title and text are the automatic translation into `contentLocale`. */
  translated?: boolean;
  /** The written language plus every language with a current translation. */
  availableLocales?: Locale[];
};

export type PublicThreadComment = ThreadCommentNode;

export type ThreadReactionSummary = {
  likes: number;
  dislikes: number;
  viewerReaction: ThreadPublicationReaction | null;
};

export type ThreadReportReason = ThreadPublicationReportReason;

export type ThreadPublicAction =
  | { kind: ThreadPublicationCommunityAction.Comment; content: string }
  | { kind: ThreadPublicationCommunityAction.ChangeRequest; suggestion: string }
  | {
      kind: ThreadPublicationCommunityAction.Report;
      commentId?: string;
      reason: ThreadReportReason;
      details?: string;
    }
  | { kind: ThreadPublicationCommunityAction.Reaction; value: ThreadPublicationReaction | null };

export type ThreadCommunityActionState = {
  comment: string;
  suggestion: string;
  reportTarget: string | null;
  reportReason: ThreadReportReason;
  reportDetails: string;
  isSubmitting: boolean;
  actionComplete: boolean;
  actionFailed: boolean;
  /** A more specific reason for a refused suggestion (own Thread, too many waiting), else null. */
  actionErrorKey: string | null;
  setComment: (value: string) => void;
  setSuggestion: (value: string) => void;
  setReportTarget: (value: string | null) => void;
  setReportReason: (value: ThreadReportReason) => void;
  setReportDetails: (value: string) => void;
  submitComment: () => void;
  submitChangeRequest: () => void;
  submitReport: () => void;
  setReaction: (value: ThreadPublicationReaction | null) => void;
};

export type ThreadPublicPageController = {
  shareUrl: string | null;
  buildExportFile: (format: ThreadPublicationExportFormat) => Promise<ThreadExportFile>;
  publication: PublicThreadPublication | undefined;
  comments: PublicThreadComment[];
  highlightedCommentId: string | null;
  commentMissing: boolean;
  commentTotal: number;
  hasMoreComments: boolean;
  isLoadingMoreComments: boolean;
  loadMoreComments: () => void;
  reactions: ThreadReactionSummary | undefined;
  isAuthenticated: boolean;
  isLoading: boolean;
  isNotFound: boolean;
  isError: boolean;
  communityLoading: boolean;
  communityError: boolean;
  loginHref: string;
  actions: ThreadCommunityActionState;
  /** Whether the signed-in reader owns this Thread; undefined for guests and while loading. */
  viewer: ThreadViewerOwnership | undefined;
  /** People whose suggestion the owner accepted or applied. */
  changeCredits: ThreadChangeRequester[];
};

export type ThreadCommunityPanelProps = {
  slug: string;
  comments: PublicThreadComment[];
  highlightedCommentId: string | null;
  /** True when the URL points at a comment that no longer exists. */
  commentMissing?: boolean;
  /** Comments and replies together; the heading falls back to the loaded roots. */
  commentTotal?: number;
  hasMoreComments: boolean;
  isLoadingMoreComments: boolean;
  loadMoreComments: () => void;
  reactions: ThreadReactionSummary | undefined;
  isAuthenticated: boolean;
  communityLoading: boolean;
  communityError: boolean;
  loginHref: string;
  actions: ThreadCommunityActionState;
};

export type ThreadPublicArticleProps = {
  publication: PublicThreadPublication;
  truncatedLabel: string;
  citationsLabel: string;
  publishedLabel: string;
  viewsLabel: string;
};

export type ThreadPublicPageViewProps = {
  state: ThreadPublicPageController;
};

export type ThreadPublicReportFormProps = {
  commentId: string;
  actions: ThreadCommunityActionState;
};

export type ThreadPublicQueries = {
  publication: UseQueryResult<PublicThreadPublication>;
  comments: ThreadCommentsFeed;
  reactions: UseQueryResult<ThreadReactionSummary>;
};

export type ThreadPublicMutation = UseMutationResult<
  ThreadReactionSummary | null,
  Error,
  ThreadPublicAction
>;

export type ThreadChangeRequestsProps = {
  publicationId: string;
  revisionSource: NonNullable<ThreadGenerationState['draft']> | null;
  onRevisionStarted: (revisionId: string) => void;
  /** Opens the editor, with the suggestion beside it, after an owner accepts one to apply it by hand. */
  onEditMyself?: (suggestion: ThreadEditorSuggestion) => void;
};

export type ThreadGenerationFormOptions = {
  /** Set when the form opens from a chat: the source chat is then not a choice. */
  fixedSourceThreadId?: string;
  defaultTopic?: string;
  onStarted: (publicationId: string) => void;
};

export type ThreadGenerationFormController = {
  threads: Array<{ id: string; title: string | null }>;
  isLoadingThreads: boolean;
  isLoadingModels: boolean;
  availableModels: ModelSelection[];
  fixedSourceThreadId: string | null;
  sourceThreadId: string;
  setSourceThreadId: (value: string) => void;
  topic: string;
  setTopic: (value: string) => void;
  isTopicLongEnough: boolean;
  isTopicTooShort: boolean;
  publicationType: ThreadPublicationType;
  setPublicationType: (value: ThreadPublicationType) => void;
  contentLocale: Locale;
  setContentLocale: (value: Locale) => void;
  spendCapUsd: string;
  setSpendCapUsd: (value: string) => void;
  selectedModels: ModelSelection[];
  changeModel: (index: number, selected: ModelSelection) => void;
  /** What the service says about each model for this account (empty when it could not be read). */
  modelAvailability: ThreadModelAvailabilityIndex;
  /** The caller's plan name, for the "not on your plan" sentence; empty when unknown. */
  planName: string;
  hasRecommendedTeam: boolean;
  /** True while all five seats are the recommended team. */
  isRecommendedSelected: boolean;
  resetToRecommended: () => void;
  hasAcknowledgedPublic: boolean;
  setHasAcknowledgedPublic: (value: boolean) => void;
  /** The request could not even be built (client-side validation). */
  hasError: boolean;
  /** What the service said when the start failed, other than a plan block. */
  startError: ThreadErrorMessage | null;
  /** The plan or role does not include Thread generation (403). */
  isPlanBlocked: boolean;
  isStarting: boolean;
  submit: (event: FormEvent<HTMLFormElement>) => void;
};

export type ThreadPublicationDetailController = {
  /** Thread creation access (ADR-242): new versions follow it, managing stays open. */
  access: FeatureAccessView;
  publicationId: string;
  selectedPublication: OwnedThreadPublication | undefined;
  generation: UseQueryResult<ThreadGenerationState>;
  revisionReview: UseQueryResult<ThreadRevisionReviewState>;
  cancel: UseMutationResult<{ publicationId: string; status: string }, Error, void>;
  publish: UseMutationResult<void, Error, void>;
  editRevision: UseMutationResult<ThreadRevisionRequestResult, Error, void>;
  unpublish: UseMutationResult<void, Error, void>;
  buildExportFile: (format: ThreadPublicationExportFormat) => Promise<ThreadExportFile>;
  publicUrl: string | null;
  editingRevision: boolean;
  setEditingRevision: (value: boolean) => void;
  revisionMarkdown: string;
  revisionCapUsd: string;
  activeRevisionId: string;
  hasDraft: boolean;
  generationFailed: boolean;
  generationCancelled: boolean;
  publicationReady: boolean;
  revisionIsTerminal: boolean;
  revisionReviewMessage: string;
  startEditing: () => void;
  /** Opens the editor and keeps the reader suggestion visible beside it. */
  startEditingFromSuggestion: (suggestion: ThreadEditorSuggestion) => void;
  editorSuggestion: ThreadEditorSuggestion | null;
  dismissEditorSuggestion: () => void;
  changeRevisionField: (field: ThreadRevisionField, value: string) => void;
  startRevisionFromChangeRequest: (revisionId: string) => void;
};

export type ThreadModelPickerProps = {
  id: string;
  label: string;
  value: ModelSelection;
  onChange: (selection: ModelSelection) => void;
  /** Models that cannot work for this account are marked with their reason and cannot be chosen. */
  availability?: ThreadModelAvailabilityIndex;
  planName?: string;
};

export type ThreadCreateDialogBodyProps = {
  threadId?: string;
  threadTitle?: string;
  onClose: () => void;
};

export type UseThreadsPageResult = {
  t: TranslateFunction;
  access: FeatureAccessView;
  isCreateOpen: boolean;
  openCreate: () => void;
  setCreateOpen: (open: boolean) => void;
  isUpgradeOpen: boolean;
  openUpgrade: () => void;
  setUpgradeOpen: (open: boolean) => void;
};

export type ThreadCreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set when opened from a chat; the list page leaves it out and the owner picks a chat. */
  threadId?: string;
  threadTitle?: string;
};

/** The banner shown after Publish: where the Thread now lives. */
export type ThreadLiveBannerProps = {
  url: string;
};

/** The draft a reader suggestion would revise, or null while it is unavailable. */
export type ThreadChangesRevisionSource = ThreadChangeRequestsProps['revisionSource'];

/** The owner's answer to one reader suggestion. */
export type ThreadChangeRequestDecision = {
  requestId: string;
  status:
    ThreadPublicationChangeRequestStatus.Accepted | ThreadPublicationChangeRequestStatus.Rejected;
  ownerResponse: string;
  /** Accepting only: with the AI review the revised article travels along; by hand it does not. */
  mode?: ThreadChangeAcceptMode;
};

/** What the owner has typed so far while answering reader suggestions. */
export type ThreadChangeRequestForm = {
  /** The request whose Accept button was pressed and who is choosing how to apply it. */
  choosingRequestId: string;
  acceptingRequestId: string;
  revisionMarkdown: string;
  spendCapUsd: string;
  ownerResponses: Record<string, string>;
  /** The revised article differs from the draft it started from. */
  revisionChanged: boolean;
  setRevisionMarkdown: (value: string) => void;
  setSpendCapUsd: (value: string) => void;
  setOwnerResponse: (requestId: string, value: string) => void;
  chooseAcceptance: (requestId: string) => void;
  beginAcceptance: (requestId: string) => void;
  cancelAcceptance: () => void;
  /** Clears what belongs to a request once it has been answered. */
  finishRequest: (requestId: string) => void;
};

export type ThreadChangeRequestsController = {
  /** False: a suggestion can be declined, but no new version can be started (ADR-242). */
  canStartRevision: boolean;
  requests: UseQueryResult<ThreadPublicationChangeRequest[]>;
  resolve: UseMutationResult<
    ThreadPublicationChangeRequestResolution,
    Error,
    ThreadChangeRequestDecision
  >;
  form: ThreadChangeRequestForm;
  /** The suggestion a notification link points at, highlighted for a few seconds. */
  highlightedId: string | null;
  chooseAcceptance: (requestId: string) => void;
  beginAcceptance: (requestId: string) => void;
  cancelAcceptance: () => void;
};

/** What the decision mutation needs besides the decision itself. */
export type ThreadChangeRequestResolveInput = {
  publicationId: string;
  revisionSource: ThreadChangesRevisionSource;
  form: ThreadChangeRequestForm;
  onRevisionStarted: (revisionId: string) => void;
  onEditMyself?: (requestId: string) => void;
};

export type ThreadCommentValidation = {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  isEmpty: boolean;
  handleSubmit: () => void;
  handleChange: (value: string) => void;
};

export type ThreadOwnerChangeBarProps = {
  publicationId: string;
  pendingChangeRequests: number;
};

export type ThreadChangeCreditsProps = {
  credits: ThreadChangeRequester[];
};

export type ThreadChangeRequestCardProps = {
  request: ThreadPublicationChangeRequest;
  controller: ThreadChangeRequestsController;
  revisionSource: ThreadChangesRevisionSource;
};

export type ThreadChangeRequestChoiceProps = {
  requestId: string;
  controller: ThreadChangeRequestsController;
  revisionSource: ThreadChangesRevisionSource;
};

export type ThreadChangeRequestRevisionFormProps = {
  requestId: string;
  controller: ThreadChangeRequestsController;
  revisionSource: ThreadChangesRevisionSource;
};

export type ThreadMyChangeRequestItemProps = {
  request: ThreadMyChangeRequest;
  highlighted: boolean;
};

/** Props of the public Thread route: `?lang` names the language of the text, not of the app. */
export type ThreadPageProps = {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ lang?: string | string[] }>;
};
