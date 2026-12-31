import { MODEL_ACCESS_CHUNK_SIZE } from '@/constants/model-picker.constants';
import { BranchCut, type MessageFeedback } from '@/enums';
import { apiClient } from '@/services/shared/api-client';
import type {
  ModelAccessEntry,
  ModelAccessRequestEntry,
  InThreadSearchMatch,
  BestOfNRequest,
  BestOfNResponse,
  ChatThread,
  ChatMessage,
  ThreadLineage,
  RegenerateMessageRequest,
  ContextSaveChoiceRequest,
  ContextSaveMode,
  ContextSaveProposalConfirmRequest,
  ContextSaveRecord,
  ConsensusRequest,
  ConsensusResponse,
  CreateThreadRequest,
  CreateMessageRequest,
  DecomposeRequest,
  DecomposeResponse,
  EscalationChainRequest,
  EscalationChainResponse,
  MessagesListResponse,
  ParallelRequest,
  ParallelResponse,
  RepairRequest,
  RepairResponse,
  SendCostEnsemblePayload,
  SendCostEnsembleResult,
  SendPipelinePayload,
  SendPipelineResult,
  SendRolePackPayload,
  SendRolePackResult,
  SendVerifyPayload,
  SendVerifyResult,
  ThreadsListResponse,
} from '@/types';
import type { AnswerPicturesResponse, AnswerPicturesSettings } from '@/types/answer-pictures.types';
import type { SaveMessageToContextRequest } from '@/types/composer-context.types';
import type { EffortModel, EffortOptions } from '@/types/composer-effort.types';
import type { DeepResearchDisclosureDecision } from '@/types/deep-research-disclosure.types';
import type { LocalModelsAvailability } from '@/types/local-model-availability.types';
import type { ReplyChoiceResult } from '@/types/reply-choice.types';
import { withPlatformCards } from '@/utilities/platform-cards.utility';

export const chatRepository = {
  async getEffortOptions(target: EffortModel | null): Promise<EffortOptions> {
    const response = await apiClient.get<EffortOptions>(
      '/chat-messages/effort-options',
      target === null ? undefined : { provider: target.provider, model: target.model },
    );
    return response.data;
  },

  async createThread(data: CreateThreadRequest): Promise<ChatThread> {
    const response = await apiClient.post<ChatThread>('/chat-threads', data);
    return response.data;
  },

  async getThreads(params?: Record<string, string>): Promise<ThreadsListResponse> {
    const response = await apiClient.get<ThreadsListResponse>('/chat-threads', params);
    return response.data;
  },

  async getThreadsPaginated(
    page: number,
    limit: number,
    params?: Record<string, string>,
  ): Promise<ThreadsListResponse> {
    const response = await apiClient.get<ThreadsListResponse>('/chat-threads', {
      ...params,
      page: String(page),
      limit: String(limit),
    });
    return response.data;
  },

  async getThread(id: string): Promise<ChatThread> {
    const response = await apiClient.get<ChatThread>(`/chat-threads/${id}`);
    return response.data;
  },

  async updateThread(id: string, data: Partial<ChatThread>): Promise<ChatThread> {
    const response = await apiClient.patch<ChatThread>(`/chat-threads/${id}`, data);
    return response.data;
  },

  async deleteThread(id: string): Promise<void> {
    await apiClient.delete(`/chat-threads/${id}`);
  },

  /**
   * Copies this conversation up to one message into a new thread.
   *
   * Non-destructive, unlike editing: the original is left exactly as it was and
   * the branch is explored beside it.
   */
  async branchThread(
    threadId: string,
    fromMessageId: string,
    cut: BranchCut = BranchCut.INCLUDE,
  ): Promise<ChatThread> {
    const response = await apiClient.post<ChatThread>(`/chat-threads/${threadId}/branch`, {
      fromMessageId,
      cut,
    });
    return response.data;
  },

  /** Where this thread sits in its branch family: its source and its branches. */
  async getThreadLineage(threadId: string): Promise<ThreadLineage> {
    const response = await apiClient.get<ThreadLineage>(`/chat-threads/${threadId}/lineage`);
    return response.data;
  },

  /** One-click "Save as context pack / Save to memory" on a message. */
  async saveMessageToContext(
    messageId: string,
    request: SaveMessageToContextRequest,
  ): Promise<ContextSaveRecord> {
    const response = await apiClient.post<ContextSaveRecord>(
      `/chat-messages/${messageId}/save-to-context`,
      request,
    );
    return response.data;
  },

  /** The user's yes or no to a listed file delete. The server keeps the list and its one-time token. */
  async answerFileDelete(messageId: string, confirm: boolean): Promise<void> {
    await apiClient.post(`/chat-messages/${messageId}/file-delete`, { confirm });
  },

  /** Answers the "which pack?" card of a chat save (ADR-134). */
  async chooseContextSavePack(
    messageId: string,
    choice: ContextSaveChoiceRequest,
  ): Promise<ContextSaveRecord> {
    const response = await apiClient.post<ContextSaveRecord>(
      `/chat-messages/${messageId}/context-save`,
      choice,
    );
    return response.data;
  },

  /** Saves the owner's confirmed (possibly edited) proposal (ADR-168). */
  async confirmContextSave(
    messageId: string,
    request: ContextSaveProposalConfirmRequest,
  ): Promise<ContextSaveRecord> {
    const response = await apiClient.post<ContextSaveRecord>(
      `/chat-messages/${messageId}/context-save/confirm`,
      request,
    );
    return response.data;
  },

  /** "Not now": drops a proposal without saving; safe to repeat (ADR-168). */
  async dismissContextSave(messageId: string): Promise<ContextSaveRecord> {
    const response = await apiClient.post<ContextSaveRecord>(
      `/chat-messages/${messageId}/context-save/dismiss`,
      {},
    );
    return response.data;
  },

  async createMessage(data: CreateMessageRequest): Promise<ChatMessage> {
    const response = await apiClient.post<ChatMessage>('/chat-messages', withPlatformCards(data));
    return response.data;
  },

  async getMessages(
    threadId: string,
    params?: Record<string, string>,
  ): Promise<MessagesListResponse> {
    const response = await apiClient.get<MessagesListResponse>(
      `/chat-messages/thread/${threadId}`,
      params,
    );
    return response.data;
  },

  /**
   * Finds matches inside one thread, for jump-to navigation.
   *
   * Returns snippets rather than whole messages: the caller renders one-line
   * previews, and shipping full bodies to draw them wastes the payload.
   */
  async searchInThread(threadId: string, term: string): Promise<InThreadSearchMatch[]> {
    const response = await apiClient.get<InThreadSearchMatch[]>(
      `/chat-messages/thread/${threadId}/search`,
      { q: term },
    );
    return response.data;
  },

  /**
   * `before`, when given, is the id of a message already seen — the server's
   * cursor, not a page number. Omitted, it means "the newest messages."
   */
  async getMessagesPaginated(
    threadId: string,
    before: string | undefined,
    limit: number,
    signal?: AbortSignal,
  ): Promise<MessagesListResponse> {
    const response = await apiClient.get<MessagesListResponse>(
      `/chat-messages/thread/${threadId}`,
      { ...(before === undefined ? {} : { before }), limit: String(limit) },
      { signal },
    );
    return response.data;
  },

  /**
   * Rewrites a user prompt and re-runs the thread from that point.
   *
   * Destructive on the server: everything below the edited message is deleted,
   * because those were answers to a question that no longer exists.
   */
  async editMessage(
    messageId: string,
    content: string,
    contextSaveMode?: ContextSaveMode,
    disclosureConsent?: DeepResearchDisclosureDecision,
  ): Promise<ChatMessage> {
    const response = await apiClient.post<ChatMessage>(`/chat-messages/${messageId}/edit`, {
      content,
      ...(contextSaveMode === undefined ? {} : { contextSaveMode }),
      ...(disclosureConsent === undefined ? {} : { disclosureConsent }),
    });
    return response.data;
  },

  async regenerateMessage(
    messageId: string,
    choice: RegenerateMessageRequest = {},
  ): Promise<ChatMessage> {
    const response = await apiClient.post<ChatMessage>(
      `/chat-messages/${messageId}/regenerate`,
      choice,
    );
    return response.data;
  },

  async cancelStream(threadId: string): Promise<{ cancelled: boolean }> {
    const response = await apiClient.post<{ cancelled: boolean }>(
      `/chat-messages/stream/${threadId}/cancel`,
    );
    return response.data;
  },

  async setFeedback(messageId: string, feedback: MessageFeedback | null): Promise<ChatMessage> {
    const response = await apiClient.patch<ChatMessage>(`/chat-messages/${messageId}/feedback`, {
      feedback,
    });
    return response.data;
  },

  /** The answer of a comparison this chat goes on with. */
  async chooseReply(threadId: string, messageId: string): Promise<ReplyChoiceResult> {
    const response = await apiClient.post<ReplyChoiceResult>(
      `/chat-messages/thread/${threadId}/reply-choice`,
      { messageId },
    );
    return response.data;
  },

  async getAnswerPicturesSettings(): Promise<AnswerPicturesSettings> {
    const response = await apiClient.get<AnswerPicturesSettings>(
      '/chat-messages/pictures/settings',
    );
    return response.data;
  },

  /** The picture cards of an answer; the first ask of a fresh one starts making them. */
  async openAnswerPictures(messageId: string): Promise<AnswerPicturesResponse> {
    const response = await apiClient.post<AnswerPicturesResponse>(
      `/chat-messages/${messageId}/pictures`,
    );
    return response.data;
  },

  async sendParallel(data: ParallelRequest): Promise<ParallelResponse> {
    const response = await apiClient.post<ParallelResponse>(
      '/chat-messages/parallel',
      withPlatformCards(data),
    );
    return response.data;
  },

  async sendConsensus(data: ConsensusRequest): Promise<ConsensusResponse> {
    const response = await apiClient.post<ConsensusResponse>(
      '/chat-messages/consensus',
      withPlatformCards(data),
    );
    return response.data;
  },

  async sendEscalationChain(data: EscalationChainRequest): Promise<EscalationChainResponse> {
    const response = await apiClient.post<EscalationChainResponse>(
      '/chat-messages/escalation-chain',
      withPlatformCards(data),
    );
    return response.data;
  },

  async repairMessage(data: RepairRequest): Promise<RepairResponse> {
    const response = await apiClient.post<RepairResponse>('/chat-messages/repair', data);
    return response.data;
  },

  async decomposeTask(data: DecomposeRequest): Promise<DecomposeResponse> {
    const response = await apiClient.post<DecomposeResponse>(
      '/chat-messages/decompose',
      withPlatformCards(data),
    );
    return response.data;
  },

  async bestOfNMessage(data: BestOfNRequest): Promise<BestOfNResponse> {
    const response = await apiClient.post<BestOfNResponse>(
      '/chat-messages/best-of-n',
      withPlatformCards(data),
    );
    return response.data;
  },

  async sendVerify(payload: SendVerifyPayload): Promise<SendVerifyResult> {
    const res = await apiClient.post<SendVerifyResult>('/chat-messages/verify', payload);
    return res.data;
  },

  async sendPipeline(payload: SendPipelinePayload): Promise<SendPipelineResult> {
    const res = await apiClient.post<SendPipelineResult>(
      '/chat-messages/pipeline',
      withPlatformCards(payload),
    );
    return res.data;
  },

  async sendCostEnsemble(payload: SendCostEnsemblePayload): Promise<SendCostEnsembleResult> {
    const res = await apiClient.post<SendCostEnsembleResult>(
      '/chat-messages/cost-ensemble',
      withPlatformCards(payload),
    );
    return res.data;
  },

  /** What runs on this server right now: local-only pickers and the privacy-first option. */
  async getLocalModelAccess(): Promise<LocalModelsAvailability> {
    const res = await apiClient.get<LocalModelsAvailability>('/chat-messages/model-access/local');
    return res.data;
  },

  // Which of these models the signed-in user's plan lets them pick. Chunked so each request stays
  // far below the API's 100 KB body limit however long the catalogue grows.
  async getModelAccess(models: readonly ModelAccessRequestEntry[]): Promise<ModelAccessEntry[]> {
    const chunks: ModelAccessRequestEntry[][] = [];
    for (let start = 0; start < models.length; start += MODEL_ACCESS_CHUNK_SIZE) {
      chunks.push(models.slice(start, start + MODEL_ACCESS_CHUNK_SIZE));
    }
    const answers = await Promise.all(
      chunks.map(async (chunk) => {
        const res = await apiClient.post<ModelAccessEntry[]>('/chat-messages/model-access', {
          models: chunk,
        });
        return res.data;
      }),
    );
    return answers.flat();
  },

  async sendRolePack(payload: SendRolePackPayload): Promise<SendRolePackResult> {
    const res = await apiClient.post<SendRolePackResult>(
      '/chat-messages/role-pack',
      withPlatformCards(payload),
    );
    return res.data;
  },
};
