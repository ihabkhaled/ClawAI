import { z } from 'zod';

/** What a vision model answers for one request. Events are checked one by one. */
export const highlightObserveReplySchema = z.object({
  summary: z.string().max(4_000),
  events: z.array(z.unknown()).max(200),
});

export const highlightObserveEventDraftSchema = z.object({
  fromSecond: z.number(),
  toSecond: z.number(),
  tags: z.array(z.string().max(400)).max(30).default([]),
  intensity: z.number(),
  why: z.string().max(2_000).default(''),
});
