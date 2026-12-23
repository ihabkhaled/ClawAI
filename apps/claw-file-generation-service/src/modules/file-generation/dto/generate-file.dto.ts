import { FileFormat as ContractFormat } from '@claw/shared-types';
import { isEmptyOrPromptEcho } from '@claw/shared-utilities';
import { z } from 'zod';

import { FileFormat, FileGenerationKind } from '../../../generated/prisma';
import { RENDER_PDF_MAX_CONTENT_CHARS } from '../constants/document-render.constants';
import {
  EXPORT_MAX_CONTENT_CHARS,
  GENERATE_MAX_CONTENT_CHARS,
  GENERATE_MAX_PROMPT_CHARS,
} from '../constants/file-asset.constants';
import { FILE_ALLOWANCE_FEATURES } from '../constants/file-generation-queue.constants';
import { EXPORT_FORMATS, PROJECT_MAX_BATCHES } from '../constants/render-kind.constants';
import { renderRequestIssue } from '../utilities/render-kind.utility';

export const generateFileSchema = z
  .object({
    prompt: z.string().min(1).max(GENERATE_MAX_PROMPT_CHARS),
    /** Text, a JSON spec or a project manifest; empty only when `sourceFileId` is the content. */
    content: z.string().max(GENERATE_MAX_CONTENT_CHARS).default(''),
    // A free string here reached Prisma and failed there as a 500.
    format: z.nativeEnum(FileFormat),
    /** Which renderer; without it the format decides (PDF, ZIP and TXT are documents then). */
    kind: z.nativeEnum(FileGenerationKind).optional(),
    /** What `content` holds for a calendar, subtitle, book, notebook or 3D file. Default: a JSON spec,
     * or Markdown for EPUB, ODT and RTF. */
    contentFormat: z
      .enum([
        ContractFormat.JSON,
        ContractFormat.MD,
        ContractFormat.TXT,
        ContractFormat.SRT,
        ContractFormat.VTT,
      ])
      .optional(),
    sourceFileId: z.string().min(1).max(64).optional(),
    targetLanguage: z.string().trim().min(2).max(35).optional(),
    project: z
      .object({
        batches: z.array(z.string().max(GENERATE_MAX_CONTENT_CHARS)).max(PROJECT_MAX_BATCHES),
        rtl: z.boolean().optional(),
        offline: z.boolean().optional(),
        allowLorem: z.boolean().optional(),
        allowInstallHooks: z.boolean().optional(),
      })
      .strict()
      .optional(),
    provider: z.string().min(1).max(50),
    model: z.string().min(1).max(100),
    userId: z.string().min(1).max(100),
    threadId: z.string().max(100).optional(),
    userMessageId: z.string().max(100).optional(),
    assistantMessageId: z.string().max(100).optional(),
    filename: z.string().max(255).optional(),
    /** The file allowance the caller holds; consumed or released here, never by the caller. */
    reservationId: z.string().min(1).max(64).optional(),
    /** What it was reserved as, so a retry takes the same allowance. */
    reservationFeature: z.enum(FILE_ALLOWANCE_FEATURES).optional(),
  })
  .superRefine((body, context) => {
    const issue = renderRequestIssue(body);
    if (issue !== null) {
      context.addIssue({ code: 'custom', ...issue });
    }
    // A file is never made of the request handed back, or of nothing (ADR-315).
    const fromSource = body.content === '' && body.sourceFileId !== undefined;
    if (!fromSource && isEmptyOrPromptEcho(body.content, body.prompt)) {
      context.addIssue({
        code: 'custom',
        message: 'The content is empty or only repeats the request',
        path: ['content'],
      });
    }
  });

export type GenerateFileDto = z.infer<typeof generateFileSchema>;

export const reservationOwnerSchema = z.object({ userId: z.string().min(1).max(100) });

export type ReservationOwnerDto = z.infer<typeof reservationOwnerSchema>;

export const listFileGenerationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListFileGenerationsQueryDto = z.infer<typeof listFileGenerationsQuerySchema>;

/**
 * Export of text the user already has (an AI answer) as a file (F2). No model
 * is called. Capped at 200k characters; the format must be one that plain text
 * can become (never a calendar or a picture), never a free string.
 */
export const exportFileSchema = z.object({
  content: z.string().min(1).max(EXPORT_MAX_CONTENT_CHARS),
  format: z
    .nativeEnum(FileFormat)
    .refine((format) => EXPORT_FORMATS.includes(format), 'Text cannot be exported as this format'),
  title: z.string().trim().max(120).optional(),
});

export type ExportFileDto = z.infer<typeof exportFileSchema>;

/** Stateless internal PDF render (no storage): Markdown in, PDF bytes out. */
export const renderPdfSchema = z.object({
  content: z.string().min(1).max(RENDER_PDF_MAX_CONTENT_CHARS),
  title: z.string().trim().max(120).optional(),
});

export type RenderPdfDto = z.infer<typeof renderPdfSchema>;
