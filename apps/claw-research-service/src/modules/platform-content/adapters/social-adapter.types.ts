import type { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentBlocked,
  PlatformContentComment,
  PlatformContentMatch,
} from '../types/platform-content.types';

/** Meta tags of one HTML page, already entity-decoded. Absent tags are undefined. */
export type SocialOgData = {
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  type?: string;
  publishedTime?: string;
  /** The `<title>` element. */
  pageTitle?: string;
};

/** The fields an adapter fills; `socialRecord` turns them into a live record. */
export type SocialRecordFields = {
  kind?: PlatformContentKind;
  title?: string | undefined;
  caption?: string | undefined;
  author?: string | undefined;
  publishedAt?: string | undefined;
  thumbnailUrl?: string | undefined;
  imageNotes?: string[];
  comments?: PlatformContentComment[];
  warnings?: string[];
};

export type SocialOgUrlMatch = {
  canonicalUrl: string;
  kind: PlatformContentKind;
  /** Must carry `fetchUrl`: the page the og tags are read from (built from validated parts). */
  params: Record<string, string>;
};

export type SocialOgInterpretInput = {
  og: SocialOgData;
  html: string;
  match: PlatformContentMatch;
};

export type SocialOgAdapterSpec = {
  id: string;
  platform: string;
  hosts: readonly string[];
  matchUrl: (url: URL) => SocialOgUrlMatch | null;
  interpret: (input: SocialOgInterpretInput) => SocialRecordFields | PlatformContentBlocked;
};

export type SocialBlueskyEmbedParts = {
  alts: string[];
  unlabelled: number;
  thumb?: string;
  link?: string;
  /** The HLS master playlist of a video post; its captions are listed there. */
  playlist?: string;
};

export type SocialMastodonStatusParts = { account?: string; text: string; publishedAt?: string };
