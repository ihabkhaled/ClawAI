/** Every number the video project reads, taken from the registry (rule 76) at the start of each job step. */
export interface VideoProjectSettings {
  projectsEnabled: boolean;
  filmedEnabled: boolean;
  drawnEnabled: boolean;
  maxSeconds: number;
  defaultSeconds: number;
  maxShots: number;
  parallelShots: number;
  remakesPerShot: number;
  confirmAboveCents: number;
  maxCostCents: number;
  platformDailyCents: number;
  vendorClipsPerDay: number;
  jobTimeoutMinutes: number;
  shotTimeoutMinutes: number;
  pollSeconds: number;
  queueLimit: number;
  shotKeepDays: number;
  perUserAtOnce: number;
  leaseSeconds: number;
  workerTickSeconds: number;
  workerConcurrency: number;
  maxResumes: number;
  assembleAttempts: number;
  quoteValidMinutes: number;
  freePerMonth: number;
  freeMaxSeconds: number;
  freeMaxCostCents: number;
  draftReleaseMinutes: number;
  listPageSize: number;
  captionChars: number;
  /** The longest music piece, `media.music.maxSeconds`: the music of a video is never longer. */
  musicMaxSeconds: number;
  /** Lowest judge score a clip needs to pass, `media.check.passScore` (0 to 100). */
  checkPassScore: number;
  endCardSeconds: number;
  /** The dip to black between two clips, `media.video.fadeMs`. */
  fadeMs: number;
  defaultHeight: number;
  maxHeight: number;
  captionsDefault: boolean;
  musicDefault: boolean;
  voiceDefault: boolean;
  /** `media.check.enabled`: the judge looks at a first-try clip and sends a bad one back once. */
  checkEnabled: boolean;
  /** `media.enabled` and `media.image.enabled`: off plans no pictures for drawn scenes. */
  picturesEnabled: boolean;
  /** `media.video.maxPicturesPerVideo`: most generated pictures in one drawn video. */
  maxPicturesPerVideo: number;
  shapes: { landscape: boolean; portrait: boolean; square: boolean };
  director: {
    maxScenes: number;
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
}

export interface VideoSettingsReader {
  read(): VideoProjectSettings;
}

/** The on and off switches of the settings. */
export type VideoProjectSwitches = Pick<
  VideoProjectSettings,
  | 'projectsEnabled'
  | 'filmedEnabled'
  | 'drawnEnabled'
  | 'captionsDefault'
  | 'musicDefault'
  | 'voiceDefault'
  | 'checkEnabled'
  | 'picturesEnabled'
>;

/** The plain numbers of the settings: everything that is not a switch, the shapes or the director's limits. */
export type VideoProjectLimits = Omit<
  VideoProjectSettings,
  keyof VideoProjectSwitches | 'shapes' | 'director'
>;
