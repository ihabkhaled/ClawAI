import {
  API_BASE_URL,
  CHUNKED_UPLOAD_COMPLETE_TIMEOUT_MS,
  FILE_UPLOAD_TIMEOUT_MS,
} from '@/constants/api.constants';
import { apiClient } from '@/services/shared/api-client';
import type {
  UploadedFile,
  FileChunk,
  SpeechUploadHints,
  UploadFileRequest,
  ChunkedUploadStatus,
  InitChunkedUploadRequest,
} from '@/types';
import type { ArchiveEntryListing, PaginatedFiles } from '@/types/archive.types';
import type { ChunkedUploadAbortResult, FileProcessingCancelResult } from '@/types/file.types';
import { getAccessToken } from '@/utilities/api.utility';

export const filesRepository = {
  /** One page of top-level files (or of one archive's files, with `parentId`) and its meta. */
  async getFilesPage(params?: Record<string, string>): Promise<PaginatedFiles> {
    const response = await apiClient.get<PaginatedFiles>('/files', params);
    return response.data;
  },

  /** Every entry of an uploaded archive, extracted or skipped, with its status. */
  async getArchiveEntries(id: string): Promise<ArchiveEntryListing> {
    const response = await apiClient.get<ArchiveEntryListing>(`/files/${id}/archive-entries`);
    return response.data;
  },

  /**
   * The password a user typed in chat for an ARCHIVE_ENCRYPTED archive.
   * Answers with the fresh listing (still Encrypted on a wrong password;
   * COMPLETED on the right one), or an ApiClientError with `code:
   * ARCHIVE_PASSWORD_ATTEMPTS_EXCEEDED` once the server's retry cap is spent.
   */
  async submitArchivePassword(id: string, password: string): Promise<ArchiveEntryListing> {
    const response = await apiClient.post<ArchiveEntryListing>(`/files/${id}/archive-password`, {
      password,
    });
    return response.data;
  },

  /**
   * Stops a video's processing (pack §72). Owner-only; always 200. `cancelled`
   * is false when there was nothing to stop (already ready, failed or
   * cancelled). The file stays stored and attachable.
   */
  async cancelProcessing(id: string): Promise<FileProcessingCancelResult> {
    const response = await apiClient.post<FileProcessingCancelResult>(
      `/files/${id}/processing/cancel`,
    );
    return response.data;
  },

  /** One file's details: metadata only, never its bytes or text. */
  async getFile(id: string): Promise<UploadedFile> {
    const response = await apiClient.get<UploadedFile>(`/files/${id}`);
    return response.data;
  },

  /** A file's text in pieces, cut by the server for very large files. */
  async getChunks(id: string): Promise<FileChunk[]> {
    const response = await apiClient.get<FileChunk[]>(`/files/${id}/chunks`);
    return response.data;
  },

  async uploadFile(data: UploadFileRequest, signal?: AbortSignal): Promise<UploadedFile> {
    const response = await apiClient.post<UploadedFile>('/files/upload', data, {
      signal,
      // The virus scan runs before the answer; the client's 30 s default showed "Network error".
      timeout: FILE_UPLOAD_TIMEOUT_MS,
    });
    return response.data;
  },

  /** The file's own bytes, fetched with the session token (an <img> cannot send it). */
  async downloadBlob(id: string): Promise<Blob> {
    const response = await fetch(`${API_BASE_URL}/files/download/${id}`, {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    });
    if (!response.ok) {
      throw new Error(`File download failed (${String(response.status)})`);
    }
    return response.blob();
  },

  async deleteFile(id: string): Promise<void> {
    await apiClient.delete(`/files/${id}`);
  },

  // Chunked upload — used by useChunkedUpload for files above
  // CHUNKED_UPLOAD_THRESHOLD_BYTES (recordings, mainly). See
  // ChunkedUploadManager on file-service for the session semantics.
  async initChunkedUpload(
    data: InitChunkedUploadRequest,
    signal?: AbortSignal,
  ): Promise<ChunkedUploadStatus> {
    const response = await apiClient.post<ChunkedUploadStatus>('/files/upload/chunked/init', data, {
      signal,
    });
    return response.data;
  },

  async uploadChunk(
    uploadId: string,
    index: number,
    content: string,
    signal?: AbortSignal,
  ): Promise<ChunkedUploadStatus> {
    const response = await apiClient.post<ChunkedUploadStatus>(
      `/files/upload/chunked/${uploadId}/chunks/${String(index)}`,
      { content },
      { signal },
    );
    return response.data;
  },

  async getChunkedUploadStatus(uploadId: string): Promise<ChunkedUploadStatus> {
    const response = await apiClient.get<ChunkedUploadStatus>(
      `/files/upload/chunked/${uploadId}/status`,
    );
    return response.data;
  },

  async completeChunkedUpload(
    uploadId: string,
    speechHints?: SpeechUploadHints,
  ): Promise<UploadedFile> {
    const response = await apiClient.post<UploadedFile>(
      `/files/upload/chunked/${uploadId}/complete`,
      speechHints,
      // The server scans the whole file before it answers; the client's 30 s default gave up first.
      { timeout: CHUNKED_UPLOAD_COMPLETE_TIMEOUT_MS },
    );
    return response.data;
  },

  /**
   * Drops an in-progress chunked-upload session and its temp chunks on the
   * server (the user removed the file mid-upload). Owner-only and idempotent:
   * a session already gone answers `aborted: false`, never an error.
   */
  async abortChunkedUpload(uploadId: string): Promise<ChunkedUploadAbortResult> {
    const response = await apiClient.delete<ChunkedUploadAbortResult>(
      `/files/upload/chunked/${uploadId}`,
    );
    return response.data;
  },
};
