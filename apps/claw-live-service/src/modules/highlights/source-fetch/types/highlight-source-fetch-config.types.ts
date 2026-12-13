import type {
  HighlightAdminSourceFetchView,
  HighlightSourceFetchQuality,
} from '@claw/shared-types';

/** What the admin routes write to the one settings row. The token stays sealed. */
export type HighlightSourceFetchConfigWrite = {
  enabled: boolean;
  apiTokenCipher: string | null;
  quality: HighlightSourceFetchQuality;
  maxAttemptsPerJob: number;
  maxCallsPerDay: number;
  requestTimeoutSeconds: number;
  updatedBy: string;
};

/** The switch and numbers the admin view shows: the stored ones, or the defaults while there is no row. */
export type HighlightSourceFetchEffective = Pick<
  HighlightAdminSourceFetchView,
  'enabled' | 'quality' | 'maxAttemptsPerJob' | 'maxCallsPerDay' | 'requestTimeoutSeconds'
>;
