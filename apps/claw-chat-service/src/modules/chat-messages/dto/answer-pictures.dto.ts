import { z } from 'zod';

import { AnswerPicturesState } from '../enums/answer-pictures-state.enum';
import { PictureVerdict } from '../enums/picture-verdict.enum';

/** Sibling replies are checked like any other input. */
export const pagePicturesReplySchema = z.object({
  pictures: z.array(z.object({ url: z.string(), pictureUrl: z.string() })),
});

export const allowedAddressesReplySchema = z.object({ allowed: z.array(z.string()) });

export const webPictureReadSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    base64: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    finalUrl: z.string().optional(),
  }),
  z.object({ ok: z.literal(false), miss: z.string() }),
]);

export const storedWebPictureSchema = z.object({ fileId: z.string().min(1) });

/** One unknown verdict must not cost the others their answer. */
export const pictureCheckReplySchema = z.object({
  pictures: z.array(
    z.object({
      n: z.number().int(),
      verdict: z.nativeEnum(PictureVerdict).catch(PictureVerdict.PROTECTED),
    }),
  ),
});

/** `metadata.answerPictures` as stored. */
export const storedAnswerPicturesSchema = z.discriminatedUnion('state', [
  z.object({
    state: z.literal(AnswerPicturesState.WORKING),
    token: z.string(),
    startedAtMs: z.number(),
  }),
  z.object({
    state: z.literal(AnswerPicturesState.READY),
    items: z.array(
      z.object({
        fileId: z.string(),
        title: z.string(),
        url: z.string(),
        width: z.number(),
        height: z.number(),
      }),
    ),
  }),
  z.object({ state: z.literal(AnswerPicturesState.NONE) }),
]);
