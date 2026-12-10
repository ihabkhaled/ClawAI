import { tmpdir } from 'node:os';

import { Logger } from '@nestjs/common';

import {
  startYtdlpRunnerServer,
  sweepScratch,
} from './modules/sources/utilities/ytdlp-runner-server.utility';
import { YTDLP_BINARY } from './modules/sources/constants/server-pull.constants';
import {
  YTDLP_RUNNER_LISTEN_HOST,
  YTDLP_RUNNER_PORT,
  YTDLP_RUNNER_STALE_MS,
  YTDLP_RUNNER_SWEEP_MS,
} from './modules/sources/constants/ytdlp-runner.constants';

/**
 * Entry point of the `video-downloader` container: yt-dlp, away from live-service's secrets. It
 * reads no configuration and no secret.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger('VideoDownloader');
  // The scratch folder is a volume of this container's own: at start, all of it is from a past life.
  await sweepScratch(tmpdir(), 0);
  setInterval(() => void sweepScratch(tmpdir(), YTDLP_RUNNER_STALE_MS), YTDLP_RUNNER_SWEEP_MS);
  const server = await startYtdlpRunnerServer(
    { host: YTDLP_RUNNER_LISTEN_HOST, port: YTDLP_RUNNER_PORT },
    [YTDLP_BINARY],
  );
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void server.close().then(() => process.exit(0));
    });
  }
  logger.log('the video downloader is listening');
}

void bootstrap();
