import { VIDEO_PROJECT_API_PATHS } from '@/constants/video-project.constants';
import { apiClient } from '@/services/shared/api-client';
import type { VideoProjectWire } from '@/types/video-project-api.types';

/**
 * The video project routes. Every write answers the project as it now stands, so the card can replace its
 * cache with the answer. The price a user sees comes from the project read itself (`price`): the quote
 * is made when the project is created, and a Start on an expired quote is answered with the new quote.
 */
export const videoProjectRepository = {
  async getById(projectId: string): Promise<VideoProjectWire> {
    const response = await apiClient.get<VideoProjectWire>(VIDEO_PROJECT_API_PATHS.one(projectId));
    return response.data;
  },

  /** Confirms the price shown and starts the work. Safe to repeat: the server admits a project once. */
  async start(projectId: string): Promise<VideoProjectWire> {
    const response = await apiClient.post<VideoProjectWire>(
      VIDEO_PROJECT_API_PATHS.start(projectId),
    );
    return response.data;
  },

  /** Stops a queued or running project; finished shots stay charged and are kept, the rest is given back. */
  async stop(projectId: string): Promise<VideoProjectWire> {
    const response = await apiClient.post<VideoProjectWire>(
      VIDEO_PROJECT_API_PATHS.stop(projectId),
    );
    return response.data;
  },

  /** Tries a failed or stopped project again from its kept shots. */
  async retry(projectId: string): Promise<VideoProjectWire> {
    const response = await apiClient.post<VideoProjectWire>(
      VIDEO_PROJECT_API_PATHS.retry(projectId),
    );
    return response.data;
  },

  async retryShot(projectId: string, shotId: string): Promise<VideoProjectWire> {
    const response = await apiClient.post<VideoProjectWire>(
      VIDEO_PROJECT_API_PATHS.retryShot(projectId, shotId),
    );
    return response.data;
  },
};
