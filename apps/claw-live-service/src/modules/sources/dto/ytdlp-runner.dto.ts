import { z } from 'zod';

import {
  YTDLP_RUNNER_MAX_ARG_CHARS,
  YTDLP_RUNNER_MAX_ARGS,
  YTDLP_RUNNER_MAX_FILE_BYTES,
  YTDLP_RUNNER_MAX_FILES,
  YTDLP_RUNNER_MAX_STDERR_LINES,
} from '../constants/ytdlp-runner.constants';

/** A plain file name: no folder, no `..`. The sender of a name is never trusted with a path. */
const fileName = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[^/\\\0]+$/u)
  .refine((name) => name !== '.' && name !== '..');

const argument = z.string().max(YTDLP_RUNNER_MAX_ARG_CHARS);

export const ytdlpRunRequestSchema = z.object({
  args: z.array(argument).max(YTDLP_RUNNER_MAX_ARGS),
  timeoutMs: z.number().int().positive(),
  maxOutputBytes: z.number().int().positive(),
  stallTimeoutMs: z.number().int().positive().optional(),
  /** The caller's folder, as it appears in `args`. The runner uses one of its own instead. */
  directory: argument.min(1).optional(),
  /** A file the run reads: the argument that names it, and its content. */
  input: z.object({ path: argument.min(1), name: fileName, content: z.string() }).optional(),
});
export type YtdlpRunRequest = z.infer<typeof ytdlpRunRequestSchema>;

/** The first line of an answer. The files follow it, in this order, as raw bytes. */
export const ytdlpRunReplySchema = z.object({
  errorCode: z.string().max(64).nullable(),
  exitCode: z.number().int().nullable(),
  /** Base64. */
  stdout: z.string(),
  stderrTail: z.string(),
  stderrLines: z.array(z.string()).max(YTDLP_RUNNER_MAX_STDERR_LINES),
  files: z
    .array(
      z.object({ name: fileName, size: z.number().int().min(0).max(YTDLP_RUNNER_MAX_FILE_BYTES) }),
    )
    .max(YTDLP_RUNNER_MAX_FILES),
});
export type YtdlpRunReply = z.infer<typeof ytdlpRunReplySchema>;
