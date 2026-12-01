import { SPEECH_COST_API_PATH } from '@/constants/speech-cost.constants';
import { apiClient } from '@/services/shared/api-client';
import type { SpeechCostReport } from '@/types/speech-cost.types';

/** What the platform paid for speech-to-text that no user was charged (ADMIN_USAGE_VIEW). */
export const speechCostAdminRepository = {
  async getReport(days: number): Promise<SpeechCostReport> {
    const response = await apiClient.get<SpeechCostReport>(SPEECH_COST_API_PATH, {
      days: String(days),
    });
    return response.data;
  },
};
