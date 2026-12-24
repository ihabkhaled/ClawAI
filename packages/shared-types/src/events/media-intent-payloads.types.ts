/** What the user said about a video they want made (VIDEO turns only). Every field is optional; the admin defaults fill the rest. */
export interface VideoMediaIntentPayload {
  seconds?: number;
  shape?: '16:9' | '9:16' | '1:1';
  height?: 360 | 480 | 720 | 1080;
  style?: 'clean' | 'bold' | 'night' | 'paper' | 'neon' | 'story';
  look?: 'DRAWN' | 'FILMED';
  voice?: boolean;
  voiceLanguage?: string;
  music?: boolean;
  source?: 'ATTACHED_IMAGE' | 'ATTACHED_FILE' | 'LAST_ANSWER' | 'LAST_VIDEO';
}
