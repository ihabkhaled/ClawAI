export type VideoShape = '16:9' | '9:16' | '1:1';

export type VideoHeight = 480 | 720 | 1080;

export type VideoLengthUnitKind = 'second' | 'minute' | 'hour';

export interface VideoReadingLanguage {
  readonly id: string;
  readonly numberWords: Readonly<Record<string, number>>;
  readonly articles: readonly string[];
  readonly seconds: readonly string[];
  readonly minutes: readonly string[];
  readonly hours: readonly string[];
  readonly implicitOne: readonly string[];
  readonly fixedSeconds: Readonly<Record<string, number>>;
  readonly leftBoundary: boolean;
  readonly rightBoundary: boolean;
}

export interface VideoShapeWords {
  readonly spaced: readonly string[];
  readonly unspaced: readonly string[];
}

export interface VideoLengthLimits {
  readonly minSeconds: number;
  readonly maxSeconds: number;
}

export type VideoLengthStatus = 'within' | 'over' | 'under';

export interface VideoLengthFit {
  readonly requestedSeconds: number;
  readonly status: VideoLengthStatus;
  readonly usableSeconds: number | undefined;
  readonly shortestSeconds: number;
  readonly longestSeconds: number;
}

export type VideoHeightStatus = 'offered' | 'not-offered';

export interface VideoHeightFit {
  readonly requestedHeight: number;
  readonly status: VideoHeightStatus;
  readonly usableHeight: number | undefined;
  readonly largestOfferedHeight: number;
}

export interface VideoRequestReading {
  readonly requestedSeconds: number | undefined;
  readonly shape: VideoShape | undefined;
  readonly requestedHeight: number | undefined;
}

export interface VideoFrameSize {
  readonly width: number;
  readonly height: number;
}
