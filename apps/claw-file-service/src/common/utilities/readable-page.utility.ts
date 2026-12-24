import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';

import { HttpStatus } from '@nestjs/common';

import {
  LINK_PAGE_MAX_PARSE_CHARS,
  LINK_PAGE_MAX_TAGS,
  LINK_PAGE_MIN_ARTICLE_CHARS,
  LINK_PAGE_WORKER_HEAP_MB,
  LINK_PAGE_WORKER_SOURCE,
  PAGE_TOO_COMPLEX_CODE,
} from '../../modules/files/constants/link-file.constants';
import type { ReadablePage } from '../../modules/files/types/link-file.types';
import { BusinessException } from '../errors';
import { pageReadSlots } from './whole-file-memory-budget.utility';

/**
 * A scanned web page's own text as Markdown (ADR-315): the main article when there is one, else the
 * whole body without scripts, styles and navigation. The only file-service user of
 * `@mozilla/readability`, `linkedom` and `turndown` (rules/13). The work runs in a worker that is
 * stopped at the time limit, so no page can hold the event loop. Null when the page has no text;
 * throws PAGE_TOO_COMPLEX when it cannot be read in time.
 */
export async function readablePage(
  html: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ReadablePage | null> {
  const unreadable =
    html.length === 0 || html.length > LINK_PAGE_MAX_PARSE_CHARS || tooManyTags(html);
  return unreadable ? null : pageReadSlots.run(1, () => readInWorker(html, timeoutMs), signal);
}

function readInWorker(html: string, timeoutMs: number): Promise<ReadablePage | null> {
  const moduleRequire = createRequire(import.meta.url);
  const worker = new Worker(LINK_PAGE_WORKER_SOURCE, {
    eval: true,
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: LINK_PAGE_WORKER_HEAP_MB },
    workerData: {
      html,
      minArticleChars: LINK_PAGE_MIN_ARTICLE_CHARS,
      modules: {
        readability: moduleRequire.resolve('@mozilla/readability'),
        linkedom: moduleRequire.resolve('linkedom'),
        turndown: moduleRequire.resolve('turndown'),
      },
    },
  });
  let timer: NodeJS.Timeout | undefined;
  const page = new Promise<ReadablePage | null>((resolve, reject) => {
    timer = setTimeout(() => reject(tooComplex()), timeoutMs);
    worker.once('message', resolve);
    // Out of memory or a crash: the same answer as running out of time.
    worker.once('error', () => reject(tooComplex()));
  });
  // The place is given back only once the worker is really gone, so the limit on workers holds.
  return page.finally(async () => {
    clearTimeout(timer);
    await worker.terminate();
  });
}

function tooComplex(): BusinessException {
  return new BusinessException(
    'This page is too complex to read.',
    PAGE_TOO_COMPLEX_CODE,
    HttpStatus.UNPROCESSABLE_ENTITY,
  );
}

function tooManyTags(html: string): boolean {
  let count = 0;
  for (let at = html.indexOf('<'); at !== -1; at = html.indexOf('<', at + 1)) {
    count += 1;
    if (count > LINK_PAGE_MAX_TAGS) {
      return true;
    }
  }
  return false;
}
