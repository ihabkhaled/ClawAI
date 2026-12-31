import { apiClient } from '@/services/shared/api-client';
import type { QuestionVoiceTranscript } from '@/types/question-set.types';
import { readFileAsBase64 } from '@/utilities/file-read.utility';

/** A spoken answer read as text: the existing route, billed, scanned first, nothing stored (ADR-216). */
export const questionVoiceRepository = {
  async transcribe(file: File): Promise<QuestionVoiceTranscript> {
    const response = await apiClient.post<QuestionVoiceTranscript>('/files/transcribe-text', {
      fileName: file.name,
      contentBase64: await readFileAsBase64(file),
      mimeType: file.type,
    });
    return response.data;
  },
};
