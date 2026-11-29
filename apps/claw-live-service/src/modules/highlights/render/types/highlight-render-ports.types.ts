import type { ChargePort } from '../../contracts/ports/highlight-charge.port';
import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { HighlightFencedWriterPort } from '../../contracts/ports/highlight-fenced-writer.port';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { MediaWorkspacePort } from '../../contracts/ports/highlight-media-workspace.port';
import type { HighlightCaptionDocument } from './highlight-caption.types';
import type { HighlightRenderRequest } from './highlight-render.types';

/** The ports of other packages that making a file needs. */
export type HighlightRenderPorts = {
  workspace: MediaWorkspacePort;
  tools: MediaToolPort;
  store: ClipStorePort;
};

/** The ports a RENDER unit needs. */
export type HighlightUnitPorts = {
  writer: HighlightFencedWriterPort;
  charge: ChargePort;
  workspace: MediaWorkspacePort;
  tools: MediaToolPort;
};

/** A unit that has everything it needs to render, before anything is held or charged. */
export type HighlightPreparedRender = {
  clipId: string;
  renditionId: string;
  captions: HighlightCaptionDocument;
  request: HighlightRenderRequest;
};
