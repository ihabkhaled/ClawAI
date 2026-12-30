import { instructsAModel } from '@claw/shared-utilities';

import { mediaLinkAddress, mediaLinkSiteName } from './media-link.utility';
import type { ScreenedLink, StoredMediaLink } from '../types/media-link-turn.types';
import type { StoredPlatformContent } from '../types/platform-content.types';

/** A transcript is judged whole: an instruction can be split over its lines. */
function transcriptOf<Line extends { text: string }>(lines: Line[]): Line[] {
  return instructsAModel(lines.map((line) => line.text).join(' ')) ? [] : lines;
}

function kept(values: string[]): string[] {
  return values.filter((value) => !instructsAModel(value));
}

function screenedContent(content: StoredPlatformContent): {
  content: StoredPlatformContent;
  withheld: boolean;
} {
  const transcript = transcriptOf(content.transcript);
  const comments = content.comments.filter(
    (comment) => !instructsAModel(`${comment.author ?? ''}\n${comment.text}`),
  );
  const imageNotes = kept(content.imageNotes);
  const warnings = kept(content.warnings);
  return {
    content: { ...content, transcript, comments, imageNotes, warnings },
    withheld: [
      transcript.length < content.transcript.length,
      comments.length < content.comments.length,
      imageNotes.length < content.imageNotes.length,
      warnings.length < content.warnings.length,
    ].includes(true),
  };
}

/**
 * The link without the parts that instruct a model. The address stays; each part is judged on its own, so one
 * hostile comment does not cost the user the whole video.
 */
export function screenLinkedText(link: StoredMediaLink): ScreenedLink {
  const titleBad = instructsAModel(link.title);
  const descriptionBad = instructsAModel(link.description);
  const uploaderBad = instructsAModel(link.uploader ?? '');
  const transcript = transcriptOf(link.transcript);
  const content = link.content === undefined ? undefined : screenedContent(link.content);
  return {
    link: {
      ...link,
      title: titleBad ? mediaLinkSiteName(mediaLinkAddress(link)) : link.title,
      description: descriptionBad ? '' : link.description,
      uploader: uploaderBad ? null : link.uploader,
      transcript,
      ...(content === undefined ? {} : { content: content.content }),
    },
    withheld: [
      titleBad,
      descriptionBad,
      uploaderBad,
      transcript.length < link.transcript.length,
      content?.withheld === true,
    ].includes(true),
  };
}
