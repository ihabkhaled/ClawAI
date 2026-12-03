import { Controller, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ScanStreamService } from '../services/scan-stream.service';
import type { ScanFileResult } from '../types/files.types';

/**
 * ADR-262 addendum — the scan for a recording too big for `POST /internal/files/scan` (15 MB). Service-to-service
 * only, guarded like every `/internal/files` route (`@Public()` lifts the user JWT, the class-level
 * `ServiceTokenGuard` is the real check) and never routed at the edge (rules/68). The body is raw
 * `application/octet-stream`, piped to clamd and never held; `main.ts` leaves it out of the JSON parser and the
 * request-body budget (`applyBodyParsing`).
 *
 * Headers: `Content-Type: application/octet-stream`, `Content-Length`, `x-scan-size` (equal to it) and
 * `x-scan-media-class` (`video` or `audio`). Answers `200 { clean: true }` or the upload's 422
 * `FILE_SECURITY_CHECK_FAILED` with `reasonCodes`, 400 / 413 for the request, 503 `SCAN_BUSY` (with `Retry-After`) or
 * 503 `ANTIVIRUS_UNAVAILABLE` (send it again).
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesScanStreamController {
  constructor(private readonly scanStreamService: ScanStreamService) {}

  @Public()
  @Post('scan-stream')
  @HttpCode(HttpStatus.OK)
  async scanStream(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ScanFileResult> {
    return this.scanStreamService.scan(request, response);
  }
}
