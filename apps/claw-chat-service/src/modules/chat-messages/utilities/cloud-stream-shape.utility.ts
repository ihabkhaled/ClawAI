import { StreamedReplyShape } from '../enums/streamed-reply-shape.enum';

/**
 * The stream format a cloud call answers in, matching the URL it goes to. Undefined for native Gemini and the
 * Ollama connector, whose own formats are not read here: those calls stay buffered.
 */
export function cloudStreamShape(
  isNativeAnthropic: boolean,
  usesResponses: boolean,
  ownFormat: boolean,
): StreamedReplyShape | undefined {
  if (ownFormat) return undefined;
  if (isNativeAnthropic) return StreamedReplyShape.ANTHROPIC;
  return usesResponses ? StreamedReplyShape.OPENAI_RESPONSES : StreamedReplyShape.OPENAI_CHAT;
}
