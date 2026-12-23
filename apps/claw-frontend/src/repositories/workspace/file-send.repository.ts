import type { Locale } from '@/enums/locale.enum';
import { apiClient } from '@/services/shared/api-client';
import type {
  FileSendOutcome,
  FileSendPreview,
  FileSendReceipt,
  FileSendRequest,
} from '@/types/file-studio.types';

/** Sending one of the user's files to their own email or Drive: prepare, then a separate confirm. */
export const fileSendRepository = {
  /** Checks the file and says where it would go. Nothing is sent. */
  async prepare(
    { filename: _shownOnly, ...request }: FileSendRequest,
    language: Locale,
  ): Promise<FileSendPreview> {
    const response = await apiClient.post<FileSendPreview>('/workspace/deliveries', {
      ...request,
      language,
    });
    return response.data;
  },

  /** What became of the send one message asked for. */
  async receipt(requestId: string): Promise<FileSendReceipt> {
    const response = await apiClient.get<FileSendReceipt>(
      `/workspace/deliveries/requests/${encodeURIComponent(requestId)}`,
    );
    return response.data;
  },

  /** Sends it. The confirmation works once. */
  async confirm(deliveryId: string): Promise<FileSendOutcome> {
    const response = await apiClient.post<FileSendOutcome>(
      `/workspace/deliveries/${encodeURIComponent(deliveryId)}/confirm`,
      { confirm: true },
    );
    return response.data;
  },

  async cancel(deliveryId: string): Promise<void> {
    await apiClient.delete(`/workspace/deliveries/${encodeURIComponent(deliveryId)}`);
  },
};
