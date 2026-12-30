import type { DeepResearchQuoteAnswer } from '@claw/shared-types';

import { apiClient } from '@/services/shared/api-client';
import type { ChatMessage } from '@/types';
import type {
  DeepResearchPreflight,
  DeepResearchSurfacePreflight,
  DeepResearchWireJob,
} from '@/types/deep-research-chat.types';
import type {
  DeepResearchDisclosureCheck,
  DeepResearchDisclosureText,
  DeepResearchTranscript,
} from '@/types/deep-research-disclosure.types';
import type {
  DeepResearchJobFullDetail,
  DeepResearchJobListResult,
} from '@/types/deep-research-jobs.types';
import type {
  DeepResearchFinishBody,
  DeepResearchTopUpBody,
} from '@/types/deep-research-pause.types';
import type {
  DeepResearchAdminView,
  DeepResearchEligibility,
  DeepResearchJob,
  DeepResearchJobDetail,
  DeepResearchPlanLimit,
  DeepResearchSettings,
  StartDeepResearchRequest,
} from '@/types/deep-research.types';
import { readFileAsBase64 } from '@/utilities/file-read.utility';

const BASE = '/research/deep';
/** chat-service `/deep-research`: the chat side of the feature (preflight, stop, summary). */
const CHAT_BASE = '/deep-research';
const messagePath = (messageId: string): string =>
  `${CHAT_BASE}/messages/${encodeURIComponent(messageId)}`;
const jobPath = (jobId: string): string => `${BASE}/jobs/${encodeURIComponent(jobId)}`;

/** research-service `/research/deep`: the signed-in user's jobs, and the admin settings. */
export const deepResearchRepository = {
  /** What the privacy warning would show. The server looks locally; nothing leaves. */
  async checkDisclosure(text: DeepResearchDisclosureText): Promise<DeepResearchDisclosureCheck> {
    const { topic, questions, focus } = text;
    const response = await apiClient.post<DeepResearchDisclosureCheck>(`${BASE}/disclosure-check`, {
      topic,
      questions,
      ...(focus === null ? {} : { focus }),
    });
    return response.data;
  },

  /** A recording read as text: billed to the caller, scanned first, nothing stored (ADR-216). */
  async transcribe(file: File): Promise<DeepResearchTranscript> {
    const response = await apiClient.post<DeepResearchTranscript>('/files/transcribe-text', {
      fileName: file.name,
      contentBase64: await readFileAsBase64(file),
      mimeType: file.type,
    });
    return response.data;
  },

  async eligibility(): Promise<DeepResearchEligibility> {
    const response = await apiClient.get<DeepResearchEligibility>(`${BASE}/eligibility`);
    return response.data;
  },

  /** The optional extras and limits of a job paid from credit; null when none are offered. */
  async quote(): Promise<DeepResearchQuoteAnswer> {
    const response = await apiClient.get<DeepResearchQuoteAnswer>(`${BASE}/quote`);
    return response.data;
  },

  /** One page of the signed-in user's jobs; `params` holds only what was set. */
  async listPage(params: Record<string, string>): Promise<DeepResearchJobListResult> {
    const response = await apiClient.get<DeepResearchJobListResult>(`${BASE}/jobs`, params);
    return response.data;
  },

  /** Can the picked model write a report, and does the remaining allowance cover it. */
  async preflight(provider: string, model: string): Promise<DeepResearchPreflight> {
    const response = await apiClient.post<DeepResearchPreflight>(`${CHAT_BASE}/preflight`, {
      provider,
      model,
    });
    return response.data;
  },

  /** The same check over EVERY model a surface will run: each weak one, and the sum of all runs. */
  async surfacePreflight(
    models: Array<{ provider: string; model: string }>,
  ): Promise<DeepResearchSurfacePreflight> {
    const response = await apiClient.post<DeepResearchSurfacePreflight>(
      `${CHAT_BASE}/surfaces/preflight`,
      { models },
    );
    return response.data;
  },

  /** Stop writing: the finished sections stay and the report is marked partial. */
  async stopWriting(messageId: string): Promise<void> {
    await apiClient.post(`${messagePath(messageId)}/stop`);
  },

  /** A short summary of the finished report, saved as a new message in the thread. */
  async summarize(messageId: string): Promise<ChatMessage> {
    const response = await apiClient.post<ChatMessage>(`${messagePath(messageId)}/summary`);
    return response.data;
  },

  async get(jobId: string): Promise<DeepResearchJobFullDetail> {
    const response = await apiClient.get<DeepResearchJobFullDetail>(jobPath(jobId));
    return response.data;
  },

  /** The job as the server sends it; the chat card reads the same cache entry as the Deep research page. */
  async getChatJob(jobId: string): Promise<DeepResearchWireJob> {
    const response = await apiClient.get<DeepResearchWireJob>(jobPath(jobId));
    return response.data;
  },

  async start(body: StartDeepResearchRequest): Promise<DeepResearchJob> {
    const response = await apiClient.post<DeepResearchJob>(`${BASE}/jobs`, body);
    return response.data;
  },

  async cancel(jobId: string): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(`${jobPath(jobId)}/cancel`);
    return response.data;
  },

  /** Takes back the privacy consent: a job still researching sends nothing more. */
  async withdrawConsent(jobId: string): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(
      `${jobPath(jobId)}/consent/withdraw`,
    );
    return response.data;
  },

  /** Adds money to a job that waits at its limit. */
  async topUp(jobId: string, body: DeepResearchTopUpBody): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(`${jobPath(jobId)}/top-up`, body);
    return response.data;
  },

  /** Stops the searching and writes the report from what was found so far. */
  async finish(jobId: string, body: DeepResearchFinishBody): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(`${jobPath(jobId)}/finish`, body);
    return response.data;
  },

  /** Removes the job and its texts; the server answers 404 for a job that is not the caller's. */
  async remove(jobId: string): Promise<void> {
    await apiClient.delete(jobPath(jobId));
  },

  async attachToChat(jobId: string, threadId: string): Promise<DeepResearchJobDetail> {
    const response = await apiClient.post<DeepResearchJobDetail>(`${jobPath(jobId)}/chat`, {
      threadId,
    });
    return response.data;
  },

  /** Puts the job's question and report at the start of the chat, so the chat can answer from it. */
  async useInThread(jobId: string, threadId: string): Promise<void> {
    await apiClient.post(
      `${CHAT_BASE}/threads/${encodeURIComponent(threadId)}/jobs/${encodeURIComponent(jobId)}`,
    );
  },

  async adminView(): Promise<DeepResearchAdminView> {
    const response = await apiClient.get<DeepResearchAdminView>(`${BASE}/admin`);
    return response.data;
  },

  async updateSettings(body: Partial<DeepResearchSettings>): Promise<DeepResearchAdminView> {
    const response = await apiClient.patch<DeepResearchAdminView>(`${BASE}/admin`, body);
    return response.data;
  },

  async savePlan(planSlug: string, body: DeepResearchPlanLimit): Promise<DeepResearchAdminView> {
    const response = await apiClient.put<DeepResearchAdminView>(
      `${BASE}/admin/plans/${encodeURIComponent(planSlug)}`,
      body,
    );
    return response.data;
  },

  async removePlan(planSlug: string): Promise<void> {
    await apiClient.delete(`${BASE}/admin/plans/${encodeURIComponent(planSlug)}`);
  },
};
