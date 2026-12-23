import { z } from 'zod';

import { MONTH_WEEKDAY } from '../constants/niche.constants';
import { StlBodyKind, TexBlockKind } from '../enums/niche.enums';

/**
 * The small JSON a model returns. Our code writes the file syntax; the model never does.
 * Counts are bounded by settings in the builders; strings are bounded by the input size limit. Every
 * object is strict: a field we do not write into the file is refused, never dropped in silence.
 */
const line = z.string().trim().min(1).max(2000);
const prose = z.string().max(200_000);
const language = z
  .string()
  // eslint-disable-next-line security/detect-unsafe-regex -- bounded repetitions
  .regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/u)
  .default('en');
// eslint-disable-next-line security/detect-unsafe-regex -- fixed length
const dateOrDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/u);

export const calendarSpecSchema = z.strictObject({
  events: z
    .array(
      z.strictObject({
        uid: z
          .string()
          .regex(/^[\w.@-]{1,200}$/u)
          .optional(),
        title: line,
        start: dateOrDateTime,
        end: dateOrDateTime.optional(),
        durationMinutes: z.number().int().min(1).max(527_040).optional(),
        timeZone: z.string().max(64).optional(),
        location: line.optional(),
        description: prose.optional(),
        reminderMinutes: z.number().int().min(0).max(40_320).optional(),
        recurrence: z
          .strictObject({
            frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
            interval: z.number().int().min(1).max(999).optional(),
            count: z.number().int().min(1).max(999).optional(),
            /** The last day (or moment) of the series, in the zone of the event. */
            until: dateOrDateTime.optional(),
            byDay: z.array(z.string().regex(MONTH_WEEKDAY)).max(7).optional(),
          })
          .optional(),
      }),
    )
    .min(1),
});

const phone = z.string().trim().min(2).max(40);

export const contactsSpecSchema = z.strictObject({
  contacts: z
    .array(
      z.strictObject({
        fullName: line,
        givenName: line.optional(),
        familyName: line.optional(),
        phones: z
          .array(
            z.strictObject({ number: phone, type: z.enum(['CELL', 'HOME', 'WORK']).optional() }),
          )
          .max(10)
          .default([]),
        emails: z.array(z.email()).max(10).default([]),
        organization: line.optional(),
        title: line.optional(),
        address: line.optional(),
        url: z.url({ protocol: /^https?$/u }).optional(),
        note: prose.optional(),
      }),
    )
    .min(1),
});

export const subtitleSpecSchema = z.strictObject({
  cues: z
    .array(
      z.strictObject({
        startMs: z.number().int().min(0).max(359_999_999),
        endMs: z.number().int().min(1).max(359_999_999),
        text: z.string().max(2000),
      }),
    )
    .min(1),
});

export const notebookSpecSchema = z.strictObject({
  language: z
    .string()
    .regex(/^[a-z0-9+#-]{1,20}$/u)
    .default('python'),
  cells: z
    .array(
      z.strictObject({
        type: z.enum(['code', 'markdown']),
        source: prose,
        // Accepted and never written: a model cannot have run the cell.
        outputs: z.unknown().optional(),
      }),
    )
    .min(1),
});

export const texSpecSchema = z.strictObject({
  language,
  title: line.optional(),
  author: line.optional(),
  blocks: z
    .array(
      z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal(TexBlockKind.HEADING), text: line }),
        z.strictObject({ kind: z.literal(TexBlockKind.PARAGRAPH), text: prose }),
        z.strictObject({
          kind: z.literal(TexBlockKind.EQUATION),
          math: z.string().min(1).max(4000),
        }),
        z.strictObject({
          kind: z.literal(TexBlockKind.LIST),
          items: z.array(line).min(1).max(500),
        }),
      ]),
    )
    .min(1),
});

export const bookSpecSchema = z.strictObject({
  title: line,
  language,
  author: line.optional(),
  chapters: z.array(z.strictObject({ title: line, markdown: prose.min(1) })).min(1),
});

export const textDocumentSpecSchema = z.strictObject({
  title: line.optional(),
  language,
  text: z.string().min(1),
});

const millimetres = z.number();
const point = z.tuple([millimetres, millimetres, millimetres]);
const positive = millimetres.positive();

export const stlSpecSchema = z.strictObject({
  bodies: z
    .array(
      z.discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal(StlBodyKind.SOLID),
          boxes: z
            .array(
              z.strictObject({
                at: point,
                size: z.tuple([positive, positive, positive]),
                cut: z.boolean().default(false),
              }),
            )
            .min(1),
        }),
        z.strictObject({
          kind: z.literal(StlBodyKind.CYLINDER),
          at: point,
          radius: positive,
          height: positive,
        }),
        z.strictObject({
          kind: z.literal(StlBodyKind.TUBE),
          at: point,
          radius: positive,
          innerRadius: positive,
          height: positive,
        }),
      ]),
    )
    .min(1),
});

/** What a written notebook must read back as. */
export const notebookFileSchema = z.object({
  nbformat: z.literal(4),
  nbformat_minor: z.literal(5),
  cells: z.array(
    z.object({
      id: z.string().min(1),
      cell_type: z.enum(['code', 'markdown']),
      source: z.array(z.string()),
      outputs: z.array(z.never()).optional(),
      execution_count: z.null().optional(),
    }),
  ),
});
