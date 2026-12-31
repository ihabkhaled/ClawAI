import type { ResearchJob, ResearchJobShare, ResearchJobSource } from '../../../generated/prisma';

/** The columns of a job the public view is built from, and no others. */
export type DeepShareJob = Pick<
  ResearchJob,
  | 'userId'
  | 'status'
  | 'reportMarkdown'
  | 'reportRevision'
  | 'pagesRead'
  | 'sourcesFound'
  | 'reportExpiresAt'
>;

export type DeepShareSourceRow = Pick<
  ResearchJobSource,
  'url' | 'host' | 'title' | 'citationIndex'
>;

export type DeepShareReadable = ResearchJobShare & { job: DeepShareJob };

/** A link that works now, and when it ends. */
export type DeepShareLive = { found: DeepShareReadable; end: Date | null };

/** What the owner sees of their link. The token is never here: it cannot be read back. */
export type DeepShareStatus = {
  /** The link feature is switched on. Off, no link can be made or read; an existing one can still be stopped. */
  available: boolean;
  active: boolean;
  createdAt: string | null;
  expiresAt: string | null;
};

/** What an administrator's takedown really did: `blocked` false means no such link or job was found. */
export type DeepShareTakeDown = { removed: boolean; blocked: boolean };

/** The answer to creating a link: the only time the token leaves the service. */
export type DeepShareCreated = DeepShareStatus & { token: string };

export type DeepShareState = 'waiting' | 'working' | 'writing' | 'finished' | 'stopped';

export type DeepShareSource = {
  url: string;
  host: string;
  title: string | null;
  citationIndex: number | null;
};

/** Everything an anonymous reader may see. Built field by field: no question, owner, money or model. */
export type DeepSharePublicView = {
  state: DeepShareState;
  reportMarkdown: string | null;
  pagesRead: number;
  sourcesFound: number;
  sources: DeepShareSource[];
  expiresAt: string | null;
  /** The owner saved a version of their own: the text is no longer only what the research wrote. */
  edited: boolean;
  /** Which saved version this is, so a translation of an older one is never shown under it. */
  revision: number;
  /** A signed-in reader may ask for another language. */
  translationEnabled: boolean;
};
