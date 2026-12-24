import { VIDEO_MODEL_RENAMES } from '../constants/video-generation.constants';

/**
 * The model a call is really made and priced with. A retired id Google already reroutes (Omni 1.1 to 1.2)
 * is renamed BEFORE the vendor call and the hold, so the model asked, the model made and the price row
 * metered are one and the same, never a cheaper row for a dearer clip.
 */
export function currentVideoModelId(model: string): string {
  const bare = model.trim().replace(/^models\//u, '');
  return VIDEO_MODEL_RENAMES.get(bare.toLowerCase()) ?? model;
}
