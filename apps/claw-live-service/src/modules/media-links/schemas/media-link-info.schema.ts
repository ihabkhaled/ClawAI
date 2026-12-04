import { z } from 'zod';

const text = z.string().optional().catch(undefined);
const list = z.array(z.unknown()).optional().catch(undefined);
const length = z.number().finite().nonnegative().optional().catch(undefined);
const tracks = z.record(z.string(), z.unknown()).optional().catch(undefined);

/** The fields read from yt-dlp's metadata JSON. Untrusted: a field of another type reads as absent. */
export const mediaLinkInfoSchema = z.object({
  _type: text,
  title: text,
  description: text,
  uploader: text,
  channel: text,
  tags: list,
  duration: length,
  formats: list,
  url: text,
  ext: text,
  is_live: z.boolean().optional().catch(undefined),
  live_status: text,
  extractor_key: text,
  thumbnail: text,
  language: text,
  entries: list,
  subtitles: tracks,
  automatic_captions: tracks,
});

/** One entry of a playlist-shaped reply: a link to another page, or one picture of a carousel. */
export const mediaLinkEntrySchema = z.object({
  _type: text,
  thumbnail: text,
  duration: length,
  formats: list,
  url: text,
  ext: text,
});
