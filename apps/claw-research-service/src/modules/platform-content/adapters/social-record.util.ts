import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type { PlatformContentMatch, PlatformContentRecord } from '../types/platform-content.types';
import { capComments } from '../utilities/normalize-record.utility';
import { httpsUrlOrUndefined } from '../utilities/text.utility';
import type { SocialRecordFields } from './social-adapter.types';

/** A live record from what an adapter found; absent fields stay absent, never empty strings. */
export function socialRecord(
  match: PlatformContentMatch,
  fields: SocialRecordFields,
): PlatformContentRecord {
  const notes = (fields.imageNotes ?? []).filter((note) => note.trim().length > 0);
  const thumbnailUrl = httpsUrlOrUndefined(fields.thumbnailUrl);
  return {
    platform: match.platform,
    canonicalUrl: match.canonicalUrl,
    kind: fields.kind ?? match.kind,
    ...(fields.title === undefined || fields.title.length === 0 ? {} : { title: fields.title }),
    ...(fields.caption === undefined || fields.caption.length === 0
      ? {}
      : { caption: fields.caption }),
    ...(fields.author === undefined || fields.author.length === 0 ? {} : { author: fields.author }),
    ...(fields.publishedAt === undefined ? {} : { publishedAt: fields.publishedAt }),
    ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
    ...(notes.length === 0 ? {} : { imageNotes: notes }),
    comments: capComments(fields.comments ?? []),
    provenance: PlatformContentProvenance.LIVE,
    warnings: fields.warnings ?? [],
  };
}
