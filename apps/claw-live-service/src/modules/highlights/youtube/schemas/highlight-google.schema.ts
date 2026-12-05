import { z } from 'zod';

import {
  HIGHLIGHT_OAUTH_TOKEN_MAX_CHARS,
  HIGHLIGHT_VIDEO_ID_PATTERN,
} from '../constants/highlight-youtube.constants';

// Google's answers, read through bounded schemas. Unknown keys are dropped.

const token = z.string().min(1).max(HIGHLIGHT_OAUTH_TOKEN_MAX_CHARS);
const word = z.string().max(64);

export const highlightTokenResponseSchema = z.object({
  access_token: token,
  expires_in: z.number().int().min(1).max(86_400),
  refresh_token: token.optional(),
  scope: z.string().max(HIGHLIGHT_OAUTH_TOKEN_MAX_CHARS).optional(),
});

/** Google's token check: only the space-separated `scope` is read. */
export const highlightTokenInfoSchema = z.object({
  scope: z.string().max(HIGHLIGHT_OAUTH_TOKEN_MAX_CHARS).optional(),
});

/** The OAuth form (`error` is a string) and the Data API form (`error.errors[].reason`). */
export const highlightGoogleErrorSchema = z.object({
  error: z.union([
    z.string().max(64),
    z.object({
      errors: z
        .array(z.object({ reason: word.optional() }))
        .max(20)
        .optional(),
    }),
  ]),
});

export const highlightChannelListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().max(64),
        snippet: z.object({ title: z.string().max(1000).optional() }).optional(),
      }),
    )
    .max(50)
    .optional(),
});

export const highlightVideoSchema = z.object({
  id: z.string().regex(HIGHLIGHT_VIDEO_ID_PATTERN),
  status: z.object({ uploadStatus: word.optional(), privacyStatus: word.optional() }).optional(),
  processingDetails: z.object({ processingStatus: word.optional() }).optional(),
});

/** videos.list part=snippet, read only for the channel a video belongs to. */
export const highlightVideoOwnerListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(HIGHLIGHT_VIDEO_ID_PATTERN),
        snippet: z.object({ channelId: z.string().max(64).optional() }).optional(),
      }),
    )
    .max(50)
    .optional(),
});

export const highlightVideoListSchema = z.object({
  items: z.array(highlightVideoSchema).max(50).optional(),
});

/** channels.list part=contentDetails, read only for the channel's uploads playlist (ADR-260). */
export const highlightChannelUploadsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().max(64),
        contentDetails: z
          .object({
            relatedPlaylists: z.object({ uploads: z.string().max(64).optional() }).optional(),
          })
          .optional(),
      }),
    )
    .max(50)
    .optional(),
});

/** playlistItems.list part=snippet: the title and the video id of each entry, and the next page. */
export const highlightPlaylistItemsSchema = z.object({
  items: z
    .array(
      z.object({
        snippet: z
          .object({
            title: z.string().max(1000).optional(),
            resourceId: z.object({ videoId: z.string().regex(HIGHLIGHT_VIDEO_ID_PATTERN) }),
          })
          .optional(),
      }),
    )
    .max(50)
    .optional(),
  nextPageToken: z.string().max(256).optional(),
});

/** liveBroadcasts.list part=id: a broadcast has the same id as its video. */
export const highlightLiveBroadcastsSchema = z.object({
  items: z
    .array(z.object({ id: z.string().regex(HIGHLIGHT_VIDEO_ID_PATTERN) }))
    .max(50)
    .optional(),
  nextPageToken: z.string().max(256).optional(),
});

/** videos.list for finished live streams: title, owner, length and processing state. */
export const highlightLiveVideoListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(HIGHLIGHT_VIDEO_ID_PATTERN),
        snippet: z
          .object({
            title: z.string().max(1000).optional(),
            channelId: z.string().max(64).optional(),
          })
          .optional(),
        contentDetails: z.object({ duration: z.string().max(64).optional() }).optional(),
        status: z.object({ uploadStatus: word.optional() }).optional(),
      }),
    )
    .max(50)
    .optional(),
});

/** videos.list part=contentDetails,snippet: each video's length and the channel it belongs to. */
export const highlightVideoLengthListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().regex(HIGHLIGHT_VIDEO_ID_PATTERN),
        snippet: z.object({ channelId: z.string().max(64).optional() }).optional(),
        contentDetails: z.object({ duration: z.string().max(64).optional() }).optional(),
      }),
    )
    .max(50)
    .optional(),
});
