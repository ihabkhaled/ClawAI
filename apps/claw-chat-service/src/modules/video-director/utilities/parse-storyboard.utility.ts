import type { z } from 'zod';

import { MAX_ISSUE_PATH, REFUSAL_CODES } from '../constants/video-director.constants';
import { StoryboardKind } from '../enums/storyboard-kind.enum';
import { buildFilmedStoryboardSchema } from '../schemas/filmed-storyboard.schema';
import { motionLimitIssues, motionSpecSchema } from '../schemas/motion-storyboard.schema';
import type {
  DirectorRequest,
  ParseContext,
  ParseOutcome,
  Storyboard,
} from '../types/video-director.types';
import { parseJsonObject } from './extract-json.utility';

function describe(issue: z.core.$ZodIssue): string {
  const path = issue.path.join('.').slice(0, MAX_ISSUE_PATH);
  return path === '' ? issue.message : `${path}: ${issue.message}`;
}

function isRefusal(value: Record<string, unknown>): boolean {
  return (
    typeof value.cannot === 'string' && (REFUSAL_CODES as readonly string[]).includes(value.cannot)
  );
}

export function contextOf(request: DirectorRequest, limits: ParseContext['limits']): ParseContext {
  return {
    limits,
    assets: request.assets,
    shape: request.shape,
    voice: request.voice,
    music: request.music,
  };
}

/** Reads one model reply as a storyboard of the asked kind. It never repairs by guessing; it only reports. */
export function parseStoryboard(
  kind: StoryboardKind,
  reply: string,
  context: ParseContext,
): ParseOutcome<Storyboard> {
  if (reply.length > context.limits.maxReplyChars) {
    return { ok: false, refused: false, issues: ['the answer is too long'] };
  }
  const value = parseJsonObject(reply);
  if (value === undefined) {
    return { ok: false, refused: false, issues: ['the answer is not one JSON object'] };
  }
  if (isRefusal(value)) return { ok: false, refused: true, issues: [] };
  if (kind === StoryboardKind.FILMED) {
    const parsed = buildFilmedStoryboardSchema(context).safeParse(value);
    return parsed.success
      ? { ok: true, storyboard: parsed.data }
      : { ok: false, refused: false, issues: parsed.error.issues.map(describe) };
  }
  const parsed = motionSpecSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, refused: false, issues: parsed.error.issues.map(describe) };
  }
  const issues = motionLimitIssues(parsed.data, context);
  return issues.length === 0
    ? { ok: true, storyboard: parsed.data }
    : { ok: false, refused: false, issues };
}
