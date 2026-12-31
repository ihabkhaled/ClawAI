import type { Locale } from '@/enums/locale.enum';
import { apiClient } from '@/services/shared/api-client';
import type {
  DeepReportTranslation,
  DeepReportVersion,
  DeepReportView,
} from '@/types/deep-research-report.types';

const reportPath = (jobId: string): string =>
  `/research/deep/jobs/${encodeURIComponent(jobId)}/report`;

/** research-service `/research/deep/jobs/:id/report`: the owner's versions, edits and translations. */
export const deepResearchReportRepository = {
  async view(jobId: string): Promise<DeepReportView> {
    const response = await apiClient.get<DeepReportView>(reportPath(jobId));
    return response.data;
  },

  async version(jobId: string, revision: number): Promise<DeepReportVersion> {
    const response = await apiClient.get<DeepReportVersion>(
      `${reportPath(jobId)}/revisions/${String(revision)}`,
    );
    return response.data;
  },

  async save(jobId: string, markdown: string, baseRevision: number): Promise<DeepReportView> {
    const response = await apiClient.put<DeepReportView>(reportPath(jobId), {
      markdown,
      baseRevision,
    });
    return response.data;
  },

  async translation(jobId: string, locale: Locale): Promise<DeepReportTranslation> {
    const response = await apiClient.get<DeepReportTranslation>(
      `${reportPath(jobId)}/translations/${locale}`,
    );
    return response.data;
  },

  async translate(jobId: string, locale: Locale): Promise<DeepReportTranslation> {
    const response = await apiClient.post<DeepReportTranslation>(
      `${reportPath(jobId)}/translations`,
      { locale },
    );
    return response.data;
  },
};
