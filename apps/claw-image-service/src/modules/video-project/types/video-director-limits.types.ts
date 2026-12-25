/** The storyboard limits chat-service's director writes inside; the same numbers the create route checks again. */
export interface DirectorLimitsAnswer {
  enabled: boolean;
  limits: {
    maxShots: number;
    maxScenes: number;
    maxTotalSeconds: number;
    maxCharacters: number;
    maxPlaces: number;
    maxReferencesPerShot: number;
    maxShotPromptChars: number;
    maxTextChars: number;
    maxItems: number;
    maxSayCharsPerSecond: number;
    maxMaterialChars: number;
    maxReplyChars: number;
    maxOutputTokens: number;
  };
  defaults: { seconds: number; maxSeconds: number; height: number };
  look: { filmedEnabled: boolean; drawnEnabled: boolean };
  /** False on a plan whose video has no voice: the director then writes no spoken lines. */
  voiceIncluded: boolean;
}
