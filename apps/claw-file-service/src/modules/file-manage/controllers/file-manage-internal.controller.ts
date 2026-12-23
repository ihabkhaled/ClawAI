import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type FileManageDeleteConfirmDto,
  fileManageDeleteConfirmSchema,
  type FileManageDeletePreviewDto,
  fileManageDeletePreviewSchema,
  type FileManageSearchDto,
  fileManageSearchSchema,
} from '../dto/file-manage.dto';
import { FileManageService } from '../services/file-manage.service';
import {
  type FileManageDeletePreview,
  type FileManageDeleteResult,
  type FileManageSearchResult,
} from '../types/file-manage.types';

/** Service-to-service only (chat-service): the user is named in the body and every file is checked. */
@UseGuards(ServiceTokenGuard)
@Controller('internal/file-manage')
export class FileManageInternalController {
  constructor(private readonly fileManageService: FileManageService) {}

  @Public()
  @Post('search')
  @HttpCode(HttpStatus.OK)
  async search(
    @Body(new ZodValidationPipe(fileManageSearchSchema)) body: FileManageSearchDto,
  ): Promise<FileManageSearchResult> {
    return this.fileManageService.search(body);
  }

  @Public()
  @Post('delete-preview')
  @HttpCode(HttpStatus.OK)
  async preview(
    @Body(new ZodValidationPipe(fileManageDeletePreviewSchema)) body: FileManageDeletePreviewDto,
  ): Promise<FileManageDeletePreview> {
    return this.fileManageService.preview(body);
  }

  @Public()
  @Post('delete-confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Body(new ZodValidationPipe(fileManageDeleteConfirmSchema)) body: FileManageDeleteConfirmDto,
  ): Promise<FileManageDeleteResult> {
    return this.fileManageService.confirm(body);
  }
}
