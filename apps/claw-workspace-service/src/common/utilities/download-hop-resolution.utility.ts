import { lookup } from 'node:dns/promises';

import type { DownloadHopResolution } from '../types/download-hop-resolution.types';

async function osResolve(host: string): Promise<string[]> {
  const answers = await lookup(host, { all: true, verbatim: true });
  return answers.map((answer) => answer.address);
}

/** How a download redirect hop is resolved. Tests replace `resolve`; production never does. */
export const downloadHopResolution: DownloadHopResolution = { resolve: osResolve };
