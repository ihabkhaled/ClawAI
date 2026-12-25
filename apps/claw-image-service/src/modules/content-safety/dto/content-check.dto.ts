import { z } from 'zod';

import {
  IMAGE_ADDITIONAL_REFERENCES_BODY_MAX,
  IMAGE_REFERENCE_MAX_BASE64_LENGTH,
} from '../../image-generation/constants/image-reference.constants';
import { ContentSafetySurface } from '../enums/content-safety.enums';

// invariant(wire): our ids are far shorter than this
const ID_MAX = 100;
// invariant(wire): the longest request text a media route accepts
const TEXT_MAX = 20_000;
// invariant(wire): the words a request sends before any rewrite: the message and what it quotes
const TEXTS_MAX = 4;
// invariant(wire): longest mime type string that this route accepts
const MIME_MAX = 50;

/**
 * A user's own request, checked before anything paid is made of it. The caller names the kind of media only:
 * what happens when the judge is silent is decided here, the same as the route that would make the media.
 */
export const contentCheckSchema = z.object({
  userId: z.string().min(1).max(ID_MAX),
  surface: z.enum([ContentSafetySurface.PICTURE, ContentSafetySurface.VIDEO_PROJECT]),
  texts: z.array(z.string().max(TEXT_MAX)).max(TEXTS_MAX),
  pictures: z
    .array(
      z.object({
        base64: z.string().min(1).max(IMAGE_REFERENCE_MAX_BASE64_LENGTH),
        mimeType: z.string().max(MIME_MAX).optional(),
      }),
    )
    .max(IMAGE_ADDITIONAL_REFERENCES_BODY_MAX + 1)
    .optional(),
});

export type ContentCheckDto = z.infer<typeof contentCheckSchema>;
