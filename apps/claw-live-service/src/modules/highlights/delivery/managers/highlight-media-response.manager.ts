import { pipeline } from 'node:stream/promises';

import { HttpStatus, Injectable } from '@nestjs/common';
import type { Response } from 'express';

import type { HighlightMediaFile, HighlightMediaResponse } from '../types/highlight-delivery.types';

/**
 * Writes one download: 200, 206 or 416, never cached, never sniffed, never a referrer. The
 * validators let a browser resume an interrupted download instead of starting again.
 */
@Injectable()
export class HighlightMediaResponseManager {
  async send(response: Response, file: HighlightMediaResponse): Promise<void> {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (file.stream === null) {
      response.setHeader('Content-Range', `bytes */${String(file.totalBytes)}`);
      response.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE).end();
      return;
    }
    this.describe(response, file);
    try {
      await pipeline(file.stream, response);
    } catch {
      // The viewer closed the connection (a player does it on every seek). The headers are gone,
      // so there is nothing to answer; the pipeline already closed the file.
      response.destroy();
    }
  }

  private describe(response: Response, file: HighlightMediaFile): void {
    response.setHeader('Content-Type', file.contentType);
    response.setHeader('Content-Disposition', file.contentDisposition);
    response.setHeader('ETag', file.etag);
    response.setHeader('Last-Modified', file.lastModified);
    if (file.range === null) {
      response.status(HttpStatus.OK);
      response.setHeader('Content-Length', String(file.totalBytes));
      return;
    }
    const { start, end } = file.range;
    response.status(HttpStatus.PARTIAL_CONTENT);
    response.setHeader('Content-Length', String(end - start + 1));
    response.setHeader(
      'Content-Range',
      `bytes ${String(start)}-${String(end)}/${String(file.totalBytes)}`,
    );
  }
}
