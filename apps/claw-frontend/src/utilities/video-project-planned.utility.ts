import { VIDEO_PROJECT_PLANNED_LINES } from '@/constants/video-project-planned-lines.constants';
import { MediaGenerationKind } from '@/enums/media-generation-kind.enum';
import type { MediaGenerationView } from '@/types/media-generation.types';

/** The video whose "Your video is planned" line this reply is, or null for any other reply. */
export function readPlannedVideoId(
  items: readonly MediaGenerationView[],
  content: string,
): string | null {
  const video = items.find((item) => item.kind === MediaGenerationKind.VIDEO_PROJECT);
  return video !== undefined && VIDEO_PROJECT_PLANNED_LINES.has(content.trim()) ? video.id : null;
}
