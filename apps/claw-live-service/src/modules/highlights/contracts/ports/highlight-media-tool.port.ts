import type { HighlightProbeScope } from '../enums/highlight-probe-scope.enum';
import type {
  HighlightAudioRequest,
  HighlightDownloadedFile,
  HighlightDownloadRequest,
  HighlightFrame,
  HighlightFrameRequest,
  HighlightMediaFileInfo,
  HighlightScanRequest,
  HighlightScanResult,
  HighlightSheetFile,
  HighlightSheetRequest,
} from '../types/highlight-media.types';

/**
 * The tools that touch hostile media: yt-dlp and ffmpeg, with a minimal environment, local files
 * only and an abortable signal that kills the whole process group. Provided by media under
 * HIGHLIGHT_MEDIA_TOOL_PORT.
 */
export type MediaToolPort = {
  probeFile(
    path: string,
    signal: AbortSignal,
    scope?: HighlightProbeScope,
  ): Promise<HighlightMediaFileInfo>;
  download(
    request: HighlightDownloadRequest,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<HighlightDownloadedFile>;
  extractAudio(request: HighlightAudioRequest, signal: AbortSignal): Promise<void>;
  extractFrames(request: HighlightFrameRequest, signal: AbortSignal): Promise<HighlightFrame[]>;
  /**
   * Decodes every frame and the audio of the range once and reports one signal entry per second.
   * With `request.sheets` the same decode also writes the sweep contact sheets, which are returned
   * in `sheets` and recorded by the caller as FRAMES assets: the sweep never decodes the source a
   * second time.
   */
  scan(request: HighlightScanRequest, signal: AbortSignal): Promise<HighlightScanResult>;
  /**
   * The dense pass: contact sheets of one window (motion and detail layouts are two calls with
   * different layouts), decoded only from `startMs` to `endMs`. Output goes to
   * `request.outputDirectory` as FRAMES assets; the same hostile-media rules as every other call.
   */
  extractSheets(request: HighlightSheetRequest, signal: AbortSignal): Promise<HighlightSheetFile[]>;
};
