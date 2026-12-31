import type { MouseEvent } from 'react';
import type { UseFormReturn } from 'react-hook-form';

import type { ToastData } from '@/components/ui/use-toast';
import type { SseConnectionHealth, MessageFeedback } from '@/enums';
import type { EmailVerificationOutcome } from '@/enums/email-verification-outcome.enum';
import type { FloatingClearanceEdge } from '@/enums/floating-clearance-edge.enum';
import type { PasswordInputType } from '@/enums/password-input-type.enum';
import type { PlanGrantDurationUnit } from '@/enums/plan-grant-duration-unit.enum';
import type { PresenceFilter } from '@/enums/presence-filter.enum';
import type { ScrollDirection } from '@/enums/scroll-direction.enum';
import type { AdminCreateUserFormValues } from '@/lib/validation/admin-create-user.schema';
import type { AdminPlanGrantFormValues } from '@/lib/validation/admin-plan-grant.schema';
import type { AdminUserEditFormValues } from '@/lib/validation/admin-user.schema';
import type { ChangePasswordFormValues } from '@/lib/validation/change-password.schema';
import type {
  ConfirmOtpFormValues,
  RequestEmailChangeFormValues,
} from '@/lib/validation/email-change.schema';
import type { LoginFormValues } from '@/lib/validation/login.schema';
import type {
  ForgotPasswordFormValues,
  ResetPasswordFormValues,
} from '@/lib/validation/password-reset.schema';
import type { ProfileIdentityFormValues } from '@/lib/validation/profile.schema';
import type { RegisterFormValues } from '@/lib/validation/register.schema';
import type { FollowOutputCallback, VirtuosoHandle } from '@/lib/virtuoso';
import type { UseUserLinkedAccountsDialogStateReturn } from '@/types/admin-security-settings.types';
import type {
  PresenceSummary,
  UseUserSecurityDialogStateReturn,
  UserSecurityHandlers,
} from '@/types/admin-user-management.types';
import type { LoginFailureCopy, PasswordRuleState, SignupFailureCopy } from '@/types/auth.types';
import type {
  ComposerUploadEntry,
  ComposerAttachmentChipsProps,
  ComposerAttachmentTrayProps,
  PendingComposerUpload,
} from '@/types/composer-attachment.types';
import type { DeepResearchSendSubject } from '@/types/deep-research-chat.types';
import type { UseDeepResearchDisclosureReturn } from '@/types/deep-research-disclosure.types';
import type {
  MaskEditDialogProps,
  UseComposerMaskEditReturn,
} from '@/types/image-mask-editor.types';
import type { QuestionAnswersRequest } from '@/types/question-set.types';
import type {
  RoleOption,
  RoleSelection,
  UseUserRoleChangeReturn,
} from '@/types/role-selection.types';

import type { SidebarItem } from '../constants/sidebar.constants';

import type { AdaptiveLearningInsights } from './adaptive-learning.types';
import type { AdminUserActor } from './admin-user-capability.types';
import type { AnswerSegment } from './answer-segment.types';
import type { AdminUser, AuditLog } from './audit.types';
import type {
  AdminCreateUserRequest,
  AdminUserUpdateRequest,
  EmailChangePendingState,
} from './auth.types';
import type { ChatLimitNotice } from './chat-limit-notice.types';
import type {
  InThreadSearchMatch,
  ThreadLineage,
  ComposerQuote,
  QuotableSelection,
  RegenerateMessageRequest,
  ChatMessage,
  ChatThread,
  CreateMessageRequest,
  FallbackAttemptInfo,
  JudgeModelOption,
  MessageRenderItem,
  StreamLiveState,
  UseVirtualizedMessagesReturn,
  VisibleProgressStage,
} from './chat.types';
import type {
  ChatThreadShellProps,
  ComposerQuoteChipsProps,
  ComposerToolbarProps,
  ModelSelection,
  VirtualizedMessagesFooterProps,
  VirtualizedMessagesFooterRenderProps,
  VirtualizedMessagesProps,
} from './component.types';
import type { OrchestrationContextPackPayload } from './composer-context.types';
import type { CostEnsembleResult as CostEnsembleResultType } from './cost-ensemble.types';
import type {
  DeepResearchGateDialogProps,
  DeepResearchSendGuard,
} from './deep-research-chat.types';
import type { DeepResearchSurfaceRun } from './deep-research-surface.types';
import type { AggregatedHealth } from './health.types';
import type { TranslateFunction } from './i18n.types';
import type { ImageGeneration } from './image-generation.types';
import type { NarrationEntry } from './narration.types';
import type { PasswordStrengthResult } from './password-strength.types';
import type { CountryDialCode } from './phone.types';
import type { PipelineResult } from './pipeline.types';
import type { PlanView } from './plan.types';
import type { PluginRefPayload, UsePluginMentionSelectionReturn } from './plugin-mention.types';
import type { RecoveryStats } from './recovery.types';
import type { ReplayCaseDetail, ReplayRunSummary, RunComparisonResult } from './replay-run.types';
import type { ReplayBatchResult } from './replay.types';
import type {
  ResearchProviderListView,
  UseResearchProviderEditReturn,
} from './research-provider-edit.types';
import type {
  ResearchProviderKind,
  ResearchProviderKindDetail,
} from './research-provider-kind.types';
import type { ResearchProviderTemplate } from './research-provider-template.types';
import type {
  OrchestrationResearchPayload,
  ResearchOptions,
  ResearchProviderChoice,
  SanitizedResearchProvider,
} from './research.types';
import type { UploadProgressSnapshot } from './upload-progress.types';
import type { VideoGeneration } from './video-generation.types';
import type {
  WorkspaceConnector,
  WorkspaceHealthEvent,
  WorkspaceObject,
  WorkspaceSearchResult,
  WorkspaceSyncRun,
} from './workspace.types';

// ─── Auth hook types ────────────────────────────────────────────────────────

export type UseLoginFormReturn = {
  form: UseFormReturn<LoginFormValues>;
  showPassword: boolean;
  togglePasswordVisibility: () => void;
  rememberMe: boolean;
  handleRememberMeChange: (checked: boolean) => void;
  handleForgotPasswordClick: () => void;
  /** The sign-up screen in the reader's language, carrying the page they came from. */
  registerHref: string;
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  isPending: boolean;
  isError: boolean;
  /** Null unless the last attempt failed. Never the raw backend message. */
  failureCopy: LoginFailureCopy | null;
  /** True while a challenged sign-in solves its bot checks before the retry. */
  isCheckingBrowser: boolean;
  /** Callback ref for the Turnstile widget, rendered only once the server asks for checks. */
  setTurnstileContainer: (container: HTMLDivElement | null) => void;
  /** The submit button's label: signing in, checking the browser, or idle. */
  submitLabelKey: string;
  t: TranslateFunction;
};

export type UseRegisterFormReturn = {
  form: UseFormReturn<RegisterFormValues>;
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  isPending: boolean;
  /** The one explanation the form shows for a failed attempt; null when none. */
  failureCopy: SignupFailureCopy | null;
  /** The response's x-request-id, only for failures support may need to trace. */
  requestId: string | null;
  copyRequestId: () => void;
  /** Live state of each password rule for the typed password. */
  passwordRules: PasswordRuleState[];
  /** i18n key of an API-reported phone problem (the live check is PhoneInput's own). */
  phoneServerErrorKey: string | null;
  signInHref: string;
  resetPasswordHref: string;
  /** True while the proof of work or a third-party check is still running. Typing is never blocked. */
  isCheckingBrowser: boolean;
  /** Callback ref for the Turnstile widget (rendered only when an admin configured it). */
  setTurnstileContainer: (container: HTMLDivElement | null) => void;
  /** True from the click until the request has gone out (checks, then the call). */
  isSubmitting: boolean;
  /** The submit button's label: creating the account, checking the browser, or idle. */
  submitLabelKey: string;
  t: TranslateFunction;
};

export type UseEditUserFormReturn = {
  form: UseFormReturn<AdminUserEditFormValues>;
  roleOptions: RoleOption[];
  isRolePickerUnavailable: boolean;
  /** True once a different role is chosen: saving signs the user out. */
  isRoleChanged: boolean;
  submit: (event?: React.BaseSyntheticEvent) => Promise<void>;
};

export type UseAssignPlanFormReturn = {
  form: UseFormReturn<AdminPlanGrantFormValues>;
  submit: (event?: React.BaseSyntheticEvent) => Promise<void>;
};

export type UseCreateUserFormReturn = {
  form: UseFormReturn<AdminCreateUserFormValues>;
  roleOptions: RoleOption[];
  /** Live score of the password field, for the meter. */
  strength: PasswordStrengthResult;
  /** Writes a policy-compliant password straight into the field. */
  generate: () => void;
  reset: () => void;
  submit: (event?: React.BaseSyntheticEvent) => Promise<void>;
};

export type UseVerifyEmailPageReturn = {
  outcome: EmailVerificationOutcome;
  t: TranslateFunction;
};

export type UseCheckEmailPageReturn = {
  /** The address registration was submitted with, echoed from the query. */
  email: string | null;
  hasAddress: boolean;
  /** Sign-in link, carrying any returnTo the registration journey started with. */
  loginHref: string;
  resend: () => void;
  isResending: boolean;
  hasResent: boolean;
  /** Seconds left before another resend is allowed. 0 means it is allowed. */
  cooldownSeconds: number;
  /** Resolved button label: countdown, "again", or the first-time wording. */
  resendLabel: string;
  /** Registration created the account but could not send the confirmation email. */
  emailDeliveryFailed: boolean;
  /** The line under the title: it says the email was sent only when it was. */
  subtitleKey: string;
  t: TranslateFunction;
};

export type UseThreadListDrawerReturn = {
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  threads: ChatThread[];
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasNextPage: boolean;
  fetchNextPage: () => void;
  search: string;
  setSearch: (value: string) => void;
  handlePin: (id: string, isPinned: boolean) => void;
  handleArchive: (id: string, isArchived: boolean) => void;
  isPinPending: boolean;
  isArchivePending: boolean;
};

export type UseInThreadSearchReturn = {
  term: string;
  setTerm: (value: string) => void;
  /** Focused when the panel opens, instead of an autoFocus prop. */
  inputRef: React.RefObject<HTMLInputElement | null>;
  isOpen: boolean;
  open: () => void;
  close: () => void;
  matches: InThreadSearchMatch[];
  isSearching: boolean;
  /** False while the term is too short to search on. */
  isSearchable: boolean;
};

export type UseExportThreadReturn = {
  exportThread: () => void;
  /** False on an empty thread, so the control can disable rather than no-op. */
  canExport: boolean;
};

/** The two ways a toast names itself: the caller's text, or a key the toaster translates. */
export type ToastTitleFields = {
  title?: string;
  titleKey?: string;
};

export type UseRailClearanceReturn<T extends HTMLElement> = {
  cardRef: React.RefObject<T | null>;
};

export type UseToasterViewportReturn = {
  toasts: ToastData[];
  /** The toast region's name in the reader's language; Radix fills `{hotkey}`. */
  regionLabel: string;
  viewportRef: React.RefObject<HTMLOListElement | null>;
};

/**
 * Which registry a clearance measurement reads, and where it writes the answer.
 *
 * Two exist: the toast column clears floating controls, the floating rail
 * clears bottom-anchored page furniture.
 */
export type FloatingClearanceConfig = {
  /** CSS selector for the elements to measure. */
  selector: string;
  /** The custom property that receives the resulting pixel value. */
  variable: string;
  /** Which edge the column is anchored to, and therefore measured from. */
  edge: FloatingClearanceEdge;
};

export type UseFloatingObstacleClearanceReturn = {
  /** Force a re-measure — for callers that move a floating element themselves. */
  remeasure: () => void;
};

export type UseContextSaveCardReturn = {
  /** Opens the "Remember this" dialog for this answer's proposal. */
  review: () => void;
  /** "Not now": discards the proposal. */
  dismiss: () => void;
  isDismissing: boolean;
  choosePack: (packId: string) => void;
  chooseNewPack: () => void;
  isPending: boolean;
};

export type UseComposerQuotesReturn = {
  quotes: readonly ComposerQuote[];
  removeQuote: (key: string) => void;
};

export type UseSelectionQuoteReturn = {
  /** The quotable selection right now, or null — the button renders only for this. */
  selection: QuotableSelection | null;
  onQuote: () => void;
  label: string;
};

export type UseThreadLineageReturn = {
  lineage: ThreadLineage | null;
  isLoading: boolean;
};

export type UseBranchThreadReturn = {
  /** Forks the conversation at this message into a thread of its own. */
  branchFrom: (fromMessageId: string) => void;
  isPending: boolean;
};

export type UseMessageEditReturn = {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  draft: string;
  setDraft: (value: string) => void;
  save: () => void;
  isPending: boolean;
  /** False for an empty or unchanged draft, which the server refuses anyway. */
  canSave: boolean;
  /** Keeps this conversation and asks the edited question in a new branch. */
  saveAsBranch: () => void;
  isBranching: boolean;
  /** The privacy warning of an edited Deep research question. */
  disclosure: UseDeepResearchDisclosureReturn;
};

export type UseEditInBranchReturn = {
  /** Branches just before the message and puts `text` in the branch's composer. */
  editInBranch: (text: string) => void;
  isPending: boolean;
};

export type UseJumpToMessageReturn = {
  /** Scrolls to a message, or explains why it cannot. */
  jumpToMessage: (messageId: string) => void;
};

export type UsePasswordRotationGuardReturn = {
  /** True while the account is required to replace its current password. */
  mustRotate: boolean;
};

export type UseChangePasswordFormReturn = {
  form: UseFormReturn<ChangePasswordFormValues>;
  handleSubmit: (values: ChangePasswordFormValues) => void;
  isPending: boolean;
};

export type UseChangePasswordPageReturn = UseChangePasswordFormReturn & {
  t: TranslateFunction;
};

export type UseCreateUserDialogReturn = {
  isOpen: boolean;
  open: () => void;
  close: () => void;
};

export type UseForgotPasswordFormReturn = {
  form: UseFormReturn<ForgotPasswordFormValues>;
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  isPending: boolean;
  isSuccess: boolean;
  errorMessage: string | null;
  t: TranslateFunction;
};

// ─── Email change hook types ─────────────────────────────────────────────────────

export type UseEmailChangeCooldownReturn = {
  resendCooldownSeconds: number;
  startResendCooldown: () => void;
};

export type UseEmailChangeReturn = {
  pendingState: EmailChangePendingState | null;
  loading: boolean;
  requestForm: UseFormReturn<RequestEmailChangeFormValues>;
  otpForm: UseFormReturn<ConfirmOtpFormValues>;
  submitRequest: (event?: React.BaseSyntheticEvent) => Promise<void>;
  submitOtp: (event?: React.BaseSyntheticEvent) => Promise<void>;
  resendOtp: () => void;
  cancelChange: () => void;
  resendCooldownSeconds: number;
  t: TranslateFunction;
  isRequesting: boolean;
  isVerifying: boolean;
  isResending: boolean;
  isCancelling: boolean;
};

export type UseConfirmEmailChangeFormReturn = {
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  isInvalidToken: boolean;
  errorMessage: string | null;
  t: TranslateFunction;
};

export type UseResetPasswordFormReturn = {
  form: UseFormReturn<ResetPasswordFormValues>;
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
  isInvalidToken: boolean;
  errorMessage: string | null;
  t: TranslateFunction;
};

export type UseRedirectIfAuthenticatedReturn = {
  // False while auth state is still hydrating or a redirect is in flight —
  // the auth page must not render its form until this is true, otherwise an
  // already-logged-in user briefly sees the login form before the redirect.
  shouldRenderAuthPage: boolean;
};

// ─── Admin hook types ───────────────────────────────────────────────────────

export type UseAdminUserFiltersReturn = {
  page: number;
  pageSize: number;
  // A plain setter, not a state dispatch: the page number is clamped by
  // `usePagination`, so callers must not hand it an updater function that
  // would slip past that.
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
  search: string;
  setSearch: (value: string) => void;
  roleFilter: string;
  setRoleFilter: (value: string) => void;
  statusFilter: string;
  setStatusFilter: (value: string) => void;
  planFilter: string;
  setPlanFilter: (value: string) => void;
  verificationFilter: string;
  setVerificationFilter: (value: string) => void;
  /** null = no presence filter. */
  presenceFilter: PresenceFilter | null;
  setPresenceFilter: (value: PresenceFilter | null) => void;
  /** '' = online on any app or none; else only accounts online on that app. */
  clientFilter: string;
  setClientFilter: (value: string) => void;
};

export type UseAdminUserMutationsReturn = {
  actionPending: string | null;
  handleChangeRole: (userId: string, selection: RoleSelection) => void;
  handleDeactivate: (userId: string) => void;
  handleReactivate: (userId: string) => void;
  handleAssignPlan: (
    userId: string,
    planId: string,
    duration: number,
    grantReason: string,
    unit?: PlanGrantDurationUnit,
  ) => void;
  handleUpdateUser: (userId: string, data: AdminUserUpdateRequest) => void;
  handleTemporaryPassword: (userId: string) => void;
  handleActivate: (userId: string) => void;
  isActivatePending: boolean;
  handleCreateUser: (data: AdminCreateUserRequest) => void;
  isCreateUserPending: boolean;
  isRoleChangePending: boolean;
  isDeactivatePending: boolean;
  isReactivatePending: boolean;
  isAssignPlanPending: boolean;
  isUpdateUserPending: boolean;
  isTemporaryPasswordPending: boolean;
};

export type UseAdminUsersPageReturn = UseAdminUserFiltersReturn &
  UseAdminUserMutationsReturn & {
    /** Open/close state for the create-user dialog. */
    createDialog: UseCreateUserDialogReturn;
    t: TranslateFunction;
    user: { role: string } | null;
    /** Identity of the signed-in administrator, for the per-row capability rule. */
    actor: AdminUserActor | null;
    users: AdminUser[];
    usersMeta: { total: number; page: number; limit: number; totalPages: number } | undefined;
    plans: PlanView[];
    activeCount: number;
    usersQuery: { isLoading: boolean; isError: boolean };
    onRetry: () => void;
    /** Online-now / active-24h / banned-now counters; undefined until loaded. */
    presenceSummary: PresenceSummary | undefined;
    /** Ban, unban and set-password handlers for the table dialogs. */
    security: UserSecurityHandlers;
  };

export type UseAdminPageReturn = {
  t: TranslateFunction;
  user: { role: string } | null;
  totalUsers: number;
  activeCount: number;
  healthQuery: {
    isLoading: boolean;
    isError: boolean;
    data: AggregatedHealth | undefined;
  };
};

export type UseUserTableStateReturn = UseUserRoleChangeReturn & {
  editUser: AdminUser | null;
  openEditUser: (user: AdminUser) => void;
  closeEditUser: () => void;
  submitEditUser: (
    userId: string,
    data: AdminUserUpdateRequest,
    onUpdate: (userId: string, data: AdminUserUpdateRequest) => void,
  ) => void;
  temporaryPasswordUserId: string | null;
  requestTemporaryPassword: (userId: string) => void;
  cancelTemporaryPassword: () => void;
  confirmTemporaryPassword: (onTemporaryPassword: (userId: string) => void) => void;
  assignPlanUser: AdminUser | null;
  assignPlanTargetId: string | null;
  openAssignPlan: (user: AdminUser, planId: string) => void;
  closeAssignPlan: () => void;
  canViewUsage: boolean;
  canViewSubscription: boolean;
  usageUser: AdminUser | null;
  openUsage: (user: AdminUser) => void;
  closeUsage: () => void;
  subscriptionUser: AdminUser | null;
  openSubscription: (user: AdminUser) => void;
  closeSubscription: () => void;
} & UseUserSecurityDialogStateReturn &
  UseUserLinkedAccountsDialogStateReturn;

/**
 * Sub-hook composed FROM `useUserTableState`, not called directly from
 * `UserTable.tsx` — the TSX file may only call one controller hook (rule 12
 * in apps/claw-frontend/CLAUDE.md). Extracted only because folding the
 * assign-plan state pair directly into `useUserTableState` pushed it past
 * the 50-line hook guideline.
 */
export type UseAssignPlanDialogStateReturn = {
  assignPlanUser: AdminUser | null;
  assignPlanTargetId: string | null;
  openAssignPlan: (user: AdminUser, planId: string) => void;
  closeAssignPlan: () => void;
};

export type UseRecentAuditEventsReturn = {
  events: AuditLog[];
  isLoading: boolean;
  isError: boolean;
};

// ─── Audit hook types ───────────────────────────────────────────────────────

export type UseAuditsPageReturn = {
  t: TranslateFunction;
  page: number;
  setPage: (page: number) => void;
  pageSize: number;
  setPageSize: (size: number) => void;
  action: string | undefined;
  setAction: (value: string | undefined) => void;
  severity: string | undefined;
  setSeverity: (value: string | undefined) => void;
  search: string;
  setSearch: (value: string) => void;
  auditLogs: AuditLog[];
  meta: { total: number; page: number; limit: number; totalPages: number };
  isLoading: boolean;
  isError: boolean;
  handleActionChange: (value: string | undefined) => void;
  handleSeverityChange: (value: string | undefined) => void;
  handleSearchChange: (value: string) => void;
};

// ─── Chat hook types ────────────────────────────────────────────────────────

export type UseFileAttachmentPickerStateParams = {
  selectedFileIds: string[];
  // Routes through the same chunked/antivirus/magic-byte pipeline as paste,
  // drag-drop-onto-composer and the recorder — see use-composer-attachments.ts.
  // A prior version of this hook called useUploadFile directly, which sent
  // every paperclip-picker upload single-shot with no chunking and no
  // percent/ETA/speed readout, regardless of file size.
  ingestFiles: (files: FileList | File[]) => void;
};

export type UseFileAttachmentPickerStateReturn = {
  dragOver: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleFileUpload: (file: File) => void;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleDrop: (e: React.DragEvent) => void;
  handleDragOver: (e: React.DragEvent) => void;
  handleDragLeave: () => void;
  selectedCount: number;
};

export type UseImageErrorStateReturn = {
  isPickerOpen: boolean;
  togglePicker: () => void;
  closePicker: () => void;
};

// Reusable composer attachment ingestion (paste / drop / file-input). Uploads
// each file through the existing secure upload pipeline and, on success, adds
// the resulting fileId to the caller's selected-file list so it is sent to the
// model exactly like a paperclip-picked file.
export type UseComposerAttachmentsParams = {
  selectedFileIds: string[];
  /** A useState setter: uploads resolve concurrently, so updates are functional. */
  onChange: React.Dispatch<React.SetStateAction<string[]>>;
  disabled?: boolean;
};

export type UseComposerAttachmentsReturn = {
  ingestFiles: (files: FileList | File[] | null | undefined) => void;
  /** Drops one selected file; the tray's remove (x) button. */
  removeAttachment: (fileId: string) => void;
  isUploading: boolean;
  pendingCount: number;
  /** A failed or refused file is still shown; a send now would go without it. */
  hasFailedUpload: boolean;
  /** Says so in a toast and answers true when a send must not go out for that reason. */
  refuseSendForFailedUpload: () => boolean;
  /** Files still uploading, one tile each, before they have an id. */
  pendingUploads: PendingComposerUpload[];
  /** The most recently uploading file's percent/ETA/speed, null when idle. */
  progress: UploadProgressSnapshot | null;
  /** One entry per ingested file — what the per-attachment chips are built from. */
  uploads: ComposerUploadEntry[];
  /**
   * Drop an upload's chip / tile. While the file is still uploading this also
   * ABORTS it: no further chunk is sent and the server session is deleted.
   */
  dismissUpload: (localId: string) => void;
};

/**
 * What `useComposerAttachmentSurface` needs from `useComposerAttachments`.
 * The whole return value satisfies it; the main composer passes its state's
 * renamed fields.
 */
export type ComposerAttachmentSurfaceSource = {
  pendingUploads: UseComposerAttachmentsReturn['pendingUploads'];
  progress: UseComposerAttachmentsReturn['progress'];
  removeAttachment: UseComposerAttachmentsReturn['removeAttachment'];
  uploads: UseComposerAttachmentsReturn['uploads'];
  dismissUpload: UseComposerAttachmentsReturn['dismissUpload'];
};

export type UseComposerAttachmentSurfaceParams = {
  selectedFileIds: string[];
  onSelectedFileIdsChange: (fileIds: string[]) => void;
  attachments: ComposerAttachmentSurfaceSource;
  disabled?: boolean;
};

/**
 * The per-attachment UI of ONE composer, ready to spread: the tray (preview,
 * state line, Stop processing, cancel upload) and the chip strip (uploads that
 * never got an id — failed, not supported). Every composer surface renders
 * both from this, so chat, Compare, in-thread Compare and the labs cannot drift.
 */
export type UseComposerAttachmentSurfaceReturn = {
  attachmentTray: ComposerAttachmentTrayProps;
  attachmentChips: ComposerAttachmentChipsProps;
};

export type UseComposerDropzoneParams = {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
};

export type UseComposerDropzoneReturn = {
  isDragActive: boolean;
  handlePaste: (event: React.ClipboardEvent) => void;
  handleDragOver: (event: React.DragEvent) => void;
  handleDragEnter: (event: React.DragEvent) => void;
  handleDragLeave: (event: React.DragEvent) => void;
  handleDrop: (event: React.DragEvent) => void;
};

export type UseImageGenerationBubbleStateParams = {
  generationId: string;
};

export type UseImageGenerationBubbleStateReturn = {
  /** The row the card is showing — the chain head after a fallback or alternate. */
  activeGenId: string;
  generation: ImageGeneration | null;
  /** Translated runtime stage (+ step count when reported), or undefined. */
  stageText: string | undefined;
  handleRetry: () => void;
  handleRetryWithModel: (provider: string, model: string) => void;
  /** The shown row is still in progress, so Cancel is offered. */
  canCancel: boolean;
  /** A cancel request is in flight (the button is disabled meanwhile). */
  isCancelling: boolean;
  handleCancel: () => void;
  /** Opens the mask editor on the finished image; undefined when that is not possible. */
  onEditRegion: (() => void) | undefined;
};

export type UseMessageComposerStateParams = {
  /** Scopes the saved draft, so one thread's half-written message stays there. */
  threadId: string;
  onSend: (
    content: string,
    modelSelection?: ModelSelection,
    fileIds?: string[],
    research?: ResearchOptions,
    /** File id of a drawn inpainting mask; only ever set with fileIds[0] as its source. */
    maskFileId?: string,
    /** The plugins the message @mentioned (chips); sent as `pluginRefs`. */
    pluginRefs?: PluginRefPayload[],
  ) => void;
  isPending: boolean;
  selectedModel: ModelSelection | null;
  /** Quotes waiting in the composer; they make an empty prompt sendable. */
  quoteCount?: number;
};

/**
 * The single prop bag MessageComposer renders from.
 *
 * MessageComposer used to call three hooks itself (useTranslation,
 * usePlanFeatures, useMessageComposerState), which is the "TSX files may call
 * exactly ONE controller hook" rule broken three ways. useMessageComposer
 * composes them and hands back this bag, so the .tsx is render composition
 * only.
 */
export type UseMessageComposerReturn = {
  isPending: boolean;
  /** Says that sending stops the running answer; null while nothing runs or there is nothing to send. */
  replaceNotice: string | null;
  /** Quote chips above the textarea (Batch 2). */
  quoteChips: ComposerQuoteChipsProps;
  /** Enter may send an empty prompt when files or quotes carry the turn. */
  allowEmptySubmit: boolean;
  placeholder: string;
  sendLabel: string;
  /** Non-null only while an attachment upload is in flight. */
  uploadingLabel: string | null;
  uploadProgress: UploadProgressSnapshot | null;
  validationError: string | null;
  canSubmit: boolean;
  content: string;
  minRows: number;
  maxRows: number;
  /** ArrowUp-recall text handed to RichPromptTextarea. */
  recallHistory?: readonly string[];
  onValueChange: (value: string) => void;
  /** Enter-key submit; the textarea owns the IME-safe key contract. */
  onSubmitValue: () => void;
  onFormSubmit: (e: React.FormEvent) => void;
  onIngestFiles: (files: FileList | File[]) => void;
  /** Tiles above the textarea: what is attached, and what is still uploading. */
  attachmentTray: ComposerAttachmentTrayProps;
  toolbarProps: ComposerToolbarProps;
  /** One chip per attachment: uploading → processing → ready, or failed. */
  attachmentChips: ComposerAttachmentChipsProps;
  /** The inpainting dialog: open while an attached image is being masked. */
  maskEditDialog: MaskEditDialogProps;
  /** The `@` plugin picker's chips, handed to RichPromptTextarea. */
  pluginMentions: UsePluginMentionSelectionReturn;
  /** The box before a Deep research send (warnings, the price). */
  deepResearchGate: DeepResearchGateDialogProps;
};

export type UseMessageComposerStateReturn = {
  content: string;
  setContent: (value: string) => void;
  validationError: string | null;
  selectedFileIds: string[];
  setSelectedFileIds: (value: string[]) => void;
  research: ResearchOptions;
  setResearch: (value: ResearchOptions) => void;
  researchProviders: ResearchProviderChoice[];
  isResearchProvidersLoading: boolean;
  handleSubmit: (e: React.FormEvent) => void;
  /** Event-free submit — RichPromptTextarea owns the Enter/IME contract. */
  submit: () => void;
  handleValueChange: (value: string) => void;
  // Paste / drop ingestion — uploads files and appends their ids to
  // selectedFileIds so they are sent to the model like picked files.
  ingestFiles: (files: FileList | File[]) => void;
  isUploadingAttachment: boolean;
  attachmentUploadProgress: UploadProgressSnapshot | null;
  attachmentUploads: ComposerUploadEntry[];
  dismissAttachmentUpload: (localId: string) => void;
  pendingUploads: PendingComposerUpload[];
  removeAttachment: (fileId: string) => void;
  /** Inpainting: the open editor, the drawn mask, and its one-shot hand-out on send. */
  maskEdit: UseComposerMaskEditReturn;
  /** The plugins this message @mentions; cleared once it is sent. */
  pluginMentions: UsePluginMentionSelectionReturn;
  /** Deep research's box before sending (warnings, the price). */
  deepResearchGuard: DeepResearchSendGuard;
};

// Inputs to the keyboard / autosize / IME controller for RichPromptTextarea.
// The component itself stays a pure render — useRichPromptTextarea owns the
// imperative DOM glue and exposes a ref + handler bag.
export type UseRichPromptTextareaParams = {
  value: string;
  onChange: (next: string) => void;
  onSubmit?: () => void;
  disabled?: boolean;
  minRows?: number;
  maxRows?: number;
  // True when files are attached: plain Enter then submits an EMPTY prompt,
  // because an attachment alone is a complete message.
  allowEmptySubmit?: boolean;
  // The text ArrowUp recalls into an EMPTY composer — the user's own previous
  // message. Undefined (the default) disables recall entirely, which is why
  // the compare panel, whose textarea has no history behind it, simply omits
  // it and keeps plain caret movement.
  recallHistory?: readonly string[];
};

export type InsertedNewline = {
  value: string;
  caret: number;
};

export type UseRichPromptTextareaReturn = {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  handleChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
  handleKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  handleCompositionStart: () => void;
  handleCompositionEnd: () => void;
  handlePaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  isExpanded: boolean;
  canExpand: boolean;
  toggleExpanded: () => void;
};

export type UseThreadDetailPageParams = {
  threadId: string;
};

export type UseThreadDataControllerParams = {
  threadId: string;
  t: TranslateFunction;
  // Called after a thread-settings save succeeds, so the page-level panel
  // coordinator (whichever of Thread Settings / Judge & Referee is showing,
  // since both save through this same mutation) can close itself.
  onSettingsSaved: () => void;
};

export type UseSendMessageResult = {
  sendMessage: (data: CreateMessageRequest) => void;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  errorMessage: string | null;
};

export type UseThreadDataControllerReturn = {
  thread: ChatThread | null;
  /** The chat was deleted, never existed, or is not this person's. */
  isThreadMissing: boolean;
  messages: ChatMessage[];
  isLoadingThread: boolean;
  isLoadingMessages: boolean;
  isWaitingForResponse: boolean;
  /** Connection health, so a dead stream can say so instead of looking slow. */
  connectionHealth: SseConnectionHealth;
  fallbackAttempts: FallbackAttemptInfo[];
  streamError: string | null;
  judgeEvaluating: boolean;
  executingModel: string | null;
  judgeModel: string | null;
  progressStages: VisibleProgressStage[];
  /** The turn's narrated work log, live. */
  narration?: readonly NarrationEntry[];
  currentStageLabel: string | null;
  streamLive: StreamLiveState;
  cancelStream: () => void;
  isCancellingStream: boolean;
  isSending: boolean;
  isDeleting: boolean;
  virtualizedMessages: UseVirtualizedMessagesReturn;
  virtualizedMessagesProps: VirtualizedMessagesProps;
  threadSettings: UseThreadSettingsReturn;
  handleSend: (
    content: string,
    modelSelection?: ModelSelection,
    fileIds?: string[],
    research?: ResearchOptions,
    maskFileId?: string,
    pluginRefs?: PluginRefPayload[],
  ) => void;
  /** Sends the choices made in the questions panel as the next message. */
  handleAnswerQuestions: (questionAnswers: QuestionAnswersRequest) => void;
  handleDelete: () => void;
  handleFeedback: (messageId: string, feedback: MessageFeedback | null) => void;
  handleRegenerate: (messageId: string) => void;
};

export type UseThreadSettingsReturn = {
  systemPrompt: string;
  setSystemPrompt: (value: string) => void;
  temperature: number;
  setTemperature: (value: number) => void;
  maxTokens: string;
  setMaxTokens: (value: string) => void;
  selectedModel: ModelSelection | null;
  setSelectedModel: (value: ModelSelection | null) => void;
  handleModelChange: (value: ModelSelection | null) => void;
  contextPackIds: string[];
  setContextPackIds: (value: string[]) => void;
  judgeEnabled: boolean;
  setJudgeEnabled: (value: boolean) => void;
  judgeModel: string | null;
  setJudgeModel: (value: string | null) => void;
  judgeModelOptions: JudgeModelOption[];
  judgeModelOptionsLoading: boolean;
  criticEnabled: boolean;
  setCriticEnabled: (value: boolean) => void;
  criticModel: string | null;
  setCriticModel: (value: string | null) => void;
  criticEnablementDisabled: boolean;
  qualityThreshold: number;
  setQualityThreshold: (value: number) => void;
  maxReRouteAttempts: number;
  setMaxReRouteAttempts: (value: number) => void;
  useMemory: boolean;
  setUseMemory: (value: boolean) => void;
  useContext: boolean;
  useCrossThreadContext: boolean;
  setUseContext: (value: boolean) => void;
  setUseCrossThreadContext: (value: boolean) => void;
  handleSave: () => void;
  isPending: boolean;
  maxTokensError: string | null;
  canSave: boolean;
};

// Field-level validation state for the thread-settings form. `maxTokensError`
// carries already-translated text so the .tsx stays a pure render.
export type ThreadSettingsValidation = {
  maxTokensError: string | null;
  canSave: boolean;
};

// Return shape of the page-bootstrap controller hook. The .tsx renders a
// single <ChatThreadShell {...shellProps} /> with this prop bag — see
// `apps/claw-frontend/CLAUDE.md` rule 12: page TSX may call EXACTLY ONE
// controller hook. The shellProps bag carries everything the shell needs
// (header / messages / composer / in-thread compare / thread settings).
export type UseThreadDetailPageReturn = {
  shellProps: ChatThreadShellProps;
};

export type UseVirtualizedThreadsParams = {
  search?: string;
  showArchived?: boolean;
};

// ─── Common hook types ──────────────────────────────────────────────────────

export type UseToggleReturn = {
  isOpen: boolean;
  toggle: () => void;
  open: () => void;
  close: () => void;
};

// ─── Files hook types ───────────────────────────────────────────────────────

export type UseFileUploadZoneStateReturn = {
  isDragOver: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  handleDragOver: (e: React.DragEvent) => void;
  handleDragLeave: (e: React.DragEvent) => void;
  handleDrop: (e: React.DragEvent) => void;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleClick: () => void;
};

// ─── Layout hook types ──────────────────────────────────────────────────────

export type UseGlobalSearchControllerReturn = {
  inputRef: React.RefObject<HTMLInputElement | null>;
  // Wraps the trigger, the expanded field and the results popover, so an
  // outside-press can be distinguished from a press on the search itself.
  containerRef: React.RefObject<HTMLDivElement | null>;
  threads: ChatThread[];
  isLoading: boolean;
  search: string;
  setSearch: (value: string) => void;
  isOpen: boolean;
  showResults: boolean;
  handleToggle: () => void;
  handleSelect: (threadId: string) => void;
  handleKeyDown: (e: React.KeyboardEvent) => void;
  handleOpenChange: (open: boolean) => void;
};

export type UseSidebarControllerReturn = {
  isOpen: boolean;
  close: () => void;
  handleOverlayClick: () => void;
  items: SidebarItem[];
};

export type UseDrawerLinkReturn = {
  /** True while the drawer is open: the link takes over the drawer's history entry. */
  replace: boolean;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
};

export type UseSidebarNavItemStateReturn = {
  expanded: boolean;
  toggle: () => void;
};

export type UseSidebarVisibleItemsReturn = {
  items: SidebarItem[];
};

// ─── Replay hook types ────────────────────────────────────────────────────

export type UseReplayLabPageReturn = {
  t: TranslateFunction;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  routingMode: string | undefined;
  setRoutingMode: (value: string | undefined) => void;
  threadId: string;
  setThreadId: (value: string) => void;
  startDate: string;
  setStartDate: (value: string) => void;
  endDate: string;
  setEndDate: (value: string) => void;
  limit: number;
  setLimit: (value: number) => void;
  saveRun: boolean;
  setSaveRun: (value: boolean) => void;
  runName: string;
  setRunName: (value: string) => void;
  handleRunReplay: () => void;
  result: ReplayBatchResult | undefined;
  isPending: boolean;
  isError: boolean;
  error: Error | null;
  runs: ReplayRunSummary[];
  isRunsLoading: boolean;
  suspiciousCases: ReplayCaseDetail[];
  isSuspiciousLoading: boolean;
  handleReviewCase: (caseId: string, isRegression: boolean, notes: string) => void;
  isReviewPending: boolean;
  handlePromoteCase: (caseId: string) => void;
  isPromotePending: boolean;
  compareRunId1: string | null;
  compareRunId2: string | null;
  setCompareRunId1: (id: string | null) => void;
  setCompareRunId2: (id: string | null) => void;
  compareResult: RunComparisonResult | undefined;
  isCompareLoading: boolean;
};

// ─── Recovery hook types ─────────────────────────────────────────────────────

export type UseRecoveryPageReturn = {
  t: TranslateFunction;
  data: RecoveryStats | undefined;
  isLoading: boolean;
  isError: boolean;
};

// ─── Adaptive Learning hook types ────────────────────────────────────────────

export type UseAdaptiveLearningPageReturn = {
  t: TranslateFunction;
  insights: AdaptiveLearningInsights | undefined;
  isLoading: boolean;
  isError: boolean;
  windowDays: number;
  setWindowDays: (days: number) => void;
};

// ─── Cost Ensemble hook types ─────────────────────────────────────────────────

export type UseCostEnsembleHookPageReturn = {
  t: TranslateFunction;
  content: string;
  setContent: (v: string) => void;
  handleSend: () => void;
  canSend: boolean;
  isPending: boolean;
  isError: boolean;
  isCostEnsembleError: boolean;
  costEnsembleResult: CostEnsembleResultType | null;
  isPolling: boolean;
  isCostEnsembleReady: boolean;
  handleViewInThread: () => void;
};

// ─── Pipeline hook types ─────────────────────────────────────────────────────

export type UsePipelinePageHookReturn = {
  t: TranslateFunction;
  content: string;
  setContent: (value: string) => void;
  template: string;
  setTemplate: (value: string) => void;
  handleSend: () => void;
  canSend: boolean;
  isPending: boolean;
  isError: boolean;
  isPipelineError: boolean;
  pipelineResult: PipelineResult | null;
  isPolling: boolean;
  isPipelineReady: boolean;
  handleViewInThread: () => void;
};

// ─── Workspace hook types ─────────────────────────────────────────────────────

export type UseWorkspacePageReturn = {
  connectors: WorkspaceConnector[];
  total: number;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  selectedConnector: WorkspaceConnector | null;
  setSelectedConnector: (c: WorkspaceConnector | null) => void;
  isCreateOpen: boolean;
  setIsCreateOpen: (open: boolean) => void;
  handleDelete: (id: string) => void;
  handleHealthCheck: (id: string) => void;
  handleSync: (id: string) => void;
  isDeleting: boolean;
  isCheckingHealth: boolean;
  isSyncing: boolean;
};

export type UseWorkspaceSearchPageReturn = {
  query: string;
  setQuery: (value: string) => void;
  results: WorkspaceSearchResult[];
  total: number;
  isLoading: boolean;
  isError: boolean;
};

export type UseWorkspaceObjectDetailReturn = {
  object: WorkspaceObject | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isRefreshing: boolean;
  refreshError: Error | null;
  refresh: () => void;
};

export type UseWorkspaceSyncRunsReturn = {
  runs: WorkspaceSyncRun[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
};

export type UseWorkspaceObjectDetailPageReturn = {
  t: TranslateFunction;
  objectId: string;
  object: WorkspaceObject | undefined;
  isLoading: boolean;
  isError: boolean;
  isRefreshing: boolean;
  refreshError: Error | null;
  onRefresh: () => void;
  onBack: () => void;
};

export type UseConnectorDetailPageReturn = {
  t: TranslateFunction;
  connectorId: string;
  connector: WorkspaceConnector | undefined;
  syncRuns: WorkspaceSyncRun[];
  healthEvents: WorkspaceHealthEvent[];
  recentObjects: WorkspaceObject[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isSyncing: boolean;
  isCheckingHealth: boolean;
  isDeleting: boolean;
  isActivating: boolean;
  isAskingAi: boolean;
  onSync: () => void;
  onHealthCheck: () => void;
  onDelete: () => void;
  onAskAi: () => void;
  onBack: () => void;
};

export type ResearchProviderFormState = {
  kind: ResearchProviderKind;
  name: string;
  baseUrl: string;
  apiKey: string;
};

export type UseResearchProvidersPageReturn = {
  t: TranslateFunction;
  /** Whether the signed-in user may create, edit, delete and test providers. */
  canWrite: boolean;
  providers: SanitizedResearchProvider[];
  view: ResearchProviderListView;
  isLoading: boolean;
  isError: boolean;
  isCreateOpen: boolean;
  openCreate: () => void;
  /** The served kinds (admin view) the create form picks from. */
  kinds: ResearchProviderKindDetail[];
  closeCreate: () => void;
  form: ResearchProviderFormState;
  setFormField: <K extends keyof ResearchProviderFormState>(
    key: K,
    value: ResearchProviderFormState[K],
  ) => void;
  isCreatePending: boolean;
  createError: string | null;
  edit: UseResearchProviderEditReturn;
  pendingDelete: SanitizedResearchProvider | null;
  requestDelete: (provider: SanitizedResearchProvider) => void;
  cancelDelete: () => void;
  confirmDelete: () => Promise<void>;
  isDeletePending: boolean;
  /** The vendor templates (admin only): the engines of a row come from here. */
  templates: ResearchProviderTemplate[];
  /** A fixed translated sentence about the last failed delete, or null. */
  actionError: string | null;
  handleSubmit: () => Promise<void>;
};

// ─── Virtualized messages controller / streaming follow ─────────────────────

// Inputs to useVirtualizedMessagesController. The controller composes
// useFollowStreamingTokens with the Virtuoso wiring callbacks and produces
// the flat prop bag (`VirtualizedMessagesProps`) the .tsx spreads.
export type UseVirtualizedMessagesControllerParams = {
  conversationId: string;
  /** Null unless the last send was refused by a plan limit. */
  limitNotice: ChatLimitNotice | null;
  messages: ChatMessage[];
  isLoading: boolean;
  isFetchingPreviousPage: boolean;
  hasPreviousPage: boolean;
  firstItemIndex: number;
  isWaitingForResponse: boolean;
  fallbackAttempts: FallbackAttemptInfo[];
  streamError: string | null;
  judgeEvaluating?: boolean;
  executingModel?: string | null;
  judgeModel?: string | null;
  progressStages: VisibleProgressStage[];
  /** The turn's narrated work log, live. */
  narration?: readonly NarrationEntry[];
  /** What the model said between tool calls, live. */
  answerSegments?: readonly AnswerSegment[];
  currentStageLabel: string | null;
  streamLive?: StreamLiveState;
  onCancelStream?: () => void;
  isCancellingStream?: boolean;
  onStartReached: () => void;
  onFeedback: (messageId: string, feedback: MessageFeedback | null) => void;
  onRegenerate: (messageId: string, choice?: RegenerateMessageRequest) => void;
  /** Told when an edit starts a new run, so the page waits for its answer. */
  onRerunStarted?: () => void;
  // i18n surface forwarded into sub-components.
  loadingLabel: string;
  emptyLabel: string;
  jumpToLatestLabelKey: string;
  t: TranslateFunction;
};

export type UseVirtualizedMessagesControllerReturn = {
  /** Scrolls to a message by id; silent when it is outside the loaded window. */
  handleJumpToMessage: (messageId: string) => boolean;
  // Display states the .tsx renders directly.
  isLoading: boolean;
  isEmpty: boolean;
  /** Null unless the last send was refused by a plan limit. */
  limitNotice: ChatLimitNotice | null;
  loadingLabel: string;
  emptyLabel: string;
  persistentError: string | null;
  // Virtuoso wiring.
  virtuosoRef: React.Ref<VirtuosoHandle>;
  renderItems: MessageRenderItem[];
  itemContent: (index: number, item: MessageRenderItem) => React.ReactElement;
  headerContent: () => React.ReactElement | null;
  footerContent: (props: VirtualizedMessagesFooterRenderProps) => React.ReactElement | null;
  footerContext: VirtualizedMessagesFooterProps;
  handleFollowOutput: FollowOutputCallback;
  onAtBottomStateChange: (atBottom: boolean) => void;
  scrollerRef: (element: HTMLElement | Window | null) => void;
  handleStartReached: () => void;
  initialTopMostItemIndex: number;
  increaseViewportBy: { top: number; bottom: number };
  firstItemIndex: number;
  // Jump-to-latest pill. `unreadCount` (Phase 4) tracks messages that
  // arrived while the user was scrolled away from the bottom.
  showJumpToLatest: boolean;
  onJumpToLatest: () => void;
  unreadCount: number;
  // Forwarded so the .tsx can spread a single prop bag onto
  // <VirtualizedMessages> without re-wiring i18n.
  t: TranslateFunction;
};

// useFollowStreamingTokens — watches the last message's content length plus
// the sticky-bottom state, and imperatively scrolls Virtuoso to the last
// row when the assistant's tokens are appended in place during streaming.
//
// Virtuoso's native followOutput only triggers when the messages-array length
// changes; it cannot detect intra-row content growth. This hook bridges that
// gap.
export type UseFollowStreamingTokensParams = {
  virtuosoRef: React.RefObject<VirtuosoHandle | null>;
  isAtBottom: boolean;
  lastMessageId: string | null;
  lastContentLength: number;
  lastIndex: number;
  /**
   * Set by the controller: true until the reader scrolls UP. When provided it
   * replaces `isAtBottom` as the follow gate, because a tall block of new
   * content flips `isAtBottom` to false with no user action.
   */
  pinnedRef?: React.RefObject<boolean>;
  /** Changes whenever the footer (progress stages, narration) grows. */
  progressSignal?: number;
};

export type UseScrollUpIntentReturn = {
  pinnedRef: React.RefObject<boolean>;
  scrollerRef: (element: HTMLElement | Window | null) => void;
  pin: () => void;
};

// ─── UI primitive hook returns (Phase 1 design-system foundation) ───────────

export type UseCopyButtonReturn = {
  copied: boolean;
  onClick: () => Promise<void>;
};

export type UseKeyboardShortcutOptions = {
  enabled?: boolean;
  preventDefault?: boolean;
};

export type UsePhoneInputReturn = {
  selectedCountry: CountryDialCode;
  setSelectedCountry: (country: CountryDialCode) => void;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  filter: string;
  setFilter: (filter: string) => void;
  filteredCountries: ReadonlyArray<CountryDialCode>;
  nationalNumber: string;
  setNationalNumber: (value: string) => void;
  value: string;
  isValid: boolean;
};
export type UseScrollDirectionReturn = ScrollDirection | null;

export type UsePasswordVisibilityReturn = {
  visible: boolean;
  toggle: () => void;
  inputType: PasswordInputType;
};

export type UseProfilePageReturn = {
  form: UseFormReturn<ProfileIdentityFormValues>;
  t: TranslateFunction;
  isLoading: boolean;
  isSaving: boolean;
  email: string;
  save: (event?: React.BaseSyntheticEvent) => Promise<void>;
};

/** State for a model-roster card's full-model-list dialog. */
export type UseModelFamilyCardReturn = {
  isOpen: boolean;
  open: () => void;
  setIsOpen: (open: boolean) => void;
};

/**
 * Attachment state shared by every orchestration lab page.
 *
 * The list lives here rather than in each page so a lab cannot quietly ship
 * without it, which is how nine of the ten modes came to have no way of
 * sending a file at all.
 */
export type UseOrchestrationComposerReturn = {
  selectedFileIds: string[];
  setSelectedFileIds: (fileIds: string[]) => void;
  /** Paste and drag-drop, through the same upload pipeline as the paperclip. */
  ingestFiles: (files: FileList | File[]) => void;
  isUploading: boolean;
  pendingCount: number;
  progress: UploadProgressSnapshot | null;
  /** Tiles above the prompt: what is attached, and what is still uploading. */
  attachmentTray: ComposerAttachmentTrayProps;
  /** Failed / not-supported uploads, one chip each — the same strip chat shows. */
  attachmentChips: ComposerAttachmentChipsProps;
  /** Selected research mode + provider, defaulted to AUTO exactly like chat. */
  research: ResearchOptions;
  setResearch: (next: ResearchOptions) => void;
  researchProviders: ResearchProviderChoice[];
  isResearchProvidersLoading: boolean;
  /**
   * Ready-to-spread payload fragment. Empty object when the mode is NONE, so
   * the nine lab hooks stay a one-line `...composer.researchPayload` and the
   * "omit, never send NONE" rule lives in exactly one place.
   */
  researchPayload: OrchestrationResearchPayload;
  /** Context packs the next run carries (a lab has no thread until it runs). */
  contextPackIds: string[];
  setContextPackIds: (next: string[]) => void;
  contextPackPayload: OrchestrationContextPackPayload;
  /** The `@` plugin picker's chips; absent on a page that did not hand over its prompt. */
  pluginMentions?: UsePluginMentionSelectionReturn | undefined;
  /** research + context packs + plugin mentions, the one spread every lab hook uses. */
  sharedPayload: OrchestrationResearchPayload &
    OrchestrationContextPackPayload & { pluginRefs?: PluginRefPayload[] };
  /** The box before a Deep research send; the shell renders it once (rules/59). */
  deepResearchGate: DeepResearchGateDialogProps;
  /** Runs the send now, or after the Deep research guard; `run` gets the request id and the paid confirmation. */
  guardedSend: (run: DeepResearchSurfaceRun, subject: DeepResearchSendSubject) => boolean;
  /** Called after a successful send; a lab run is one question. */
  clear: () => void;
};

export type UseVideoGenerationBubbleStateParams = {
  generationId: string;
};

export type UseVideoGenerationBubbleStateReturn = {
  /** The row the card is showing: the chain head after an AUTO fallback. */
  activeGenId: string;
  generation: VideoGeneration | null;
  handleRetry: () => void;
  /** The shown row is still in progress, so Cancel is offered. */
  canCancel: boolean;
  /** A cancel request is in flight (the button is disabled meanwhile). */
  isCancelling: boolean;
  handleCancel: () => void;
  /** Polling gave up before the job reached an end state: the card says so, never spins forever. */
  isStatusUnknown: boolean;
};

export type UseAuthenticatedVideoReturn = {
  /** Object URL of the fetched clip, or null until it arrives. */
  blobUrl: string | null;
  /** The clip could not be fetched. */
  failed: boolean;
};
