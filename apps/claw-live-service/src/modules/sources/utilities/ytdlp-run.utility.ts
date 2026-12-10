import type {
  BoundedProcessOptions,
  BoundedProcessResult,
} from '../../../common/utilities/process.types';
import { runBoundedProcess } from '../../../common/utilities/process.utility';
import { YTDLP_BINARY } from '../constants/server-pull.constants';
import type { YtdlpRemoteTarget } from '../types/ytdlp-runner.types';
import { runRemoteYtdlp } from './ytdlp-remote-client.utility';

/** One bounded yt-dlp run: in the downloader container when there is one, otherwise here. */
export function runYtdlp(
  remote: YtdlpRemoteTarget | undefined,
  args: readonly string[],
  options: BoundedProcessOptions,
): Promise<BoundedProcessResult> {
  return remote === undefined
    ? runBoundedProcess(YTDLP_BINARY, args, options)
    : runRemoteYtdlp(remote, args, options);
}
