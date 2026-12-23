import type { SettingDefinition, SettingType, SettingValueByType } from '@claw/shared-settings';
import type { MediaLinkDescription } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightIdentifiedSource } from '../../highlights/media/types/highlight-media-module.types';
import type { MediaLinkProvenance } from '../../media-links/types/media-link.types';
import type { platformMediaDeliverSchema } from '../dto/platform-media.dto';
import type { PlatformMediaFormat } from '../enums/platform-media-format.enum';
import type { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';

/** The part of `CachedSettingsReader` this module uses. */
export type PlatformMediaSettingsReader = {
  get<T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T];
};

export type PlatformMediaDeliverRequest = z.infer<typeof platformMediaDeliverSchema>;

export type PlatformMediaDeliverResponse =
  | {
      ok: true;
      fileId: string;
      format: PlatformMediaFormat;
      durationSeconds: number;
      bytes: number;
      provenance: MediaLinkProvenance;
      /**
       * The public text of the link, for the summary the caller's model writes (and meters in
       * tokens). Untrusted: a stranger wrote it. Null when it could not be read.
       */
      summarySource: MediaLinkDescription | null;
    }
  | {
      ok: false;
      code: PlatformMediaRefusal;
      /** The number in a limit refusal (seconds, MB, or a daily count of requests or MB), else null. */
      limit: number | null;
      /** The refusal in the request's language. */
      message: string;
    };

export type PlatformMediaLimits = { maxSeconds: number; maxBytes: number; maxHeight: number };

export type PlatformMediaProbed = {
  durationSeconds: number;
  hasAudio: boolean;
  hasVideo: boolean;
};

export type PlatformMediaConvertRequest = {
  input: string;
  directory: string;
  format: PlatformMediaFormat;
  limits: PlatformMediaLimits;
  provenance: MediaLinkProvenance;
  signal: AbortSignal;
};

export type PlatformMediaOutput = {
  path: string;
  mimeType: string;
  bytes: number;
  durationSeconds: number;
};

/** One probed, allowed link on its way to a file. */
export type PlatformMediaJob = {
  source: HighlightIdentifiedSource;
  variant: readonly string[];
  format: PlatformMediaFormat;
  limits: PlatformMediaLimits;
  provenance: MediaLinkProvenance;
  blockYoutube: boolean;
  signal: AbortSignal;
};
