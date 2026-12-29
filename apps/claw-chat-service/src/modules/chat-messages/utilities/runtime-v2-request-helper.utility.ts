import {
  REQUEST_HELPER_BLOCK_HEADER,
  REQUEST_HELPER_CLOSE_TAG,
  REQUEST_HELPER_INSTRUCTIONS,
  REQUEST_HELPER_OPEN_TAG,
} from '../constants/runtime-v2-request-helper.constants';
import {
  type RequestHelperBrief,
  requestHelperBriefSchema,
} from '../dto/runtime-v2-request-helper.dto';

export function buildRequestHelperPrompt(request: string, maxInputChars: number): string {
  const cutText = request.slice(0, maxInputChars);

  let sanitizedText = cutText;
  while (
    sanitizedText.includes(REQUEST_HELPER_OPEN_TAG) ||
    sanitizedText.includes(REQUEST_HELPER_CLOSE_TAG)
  ) {
    sanitizedText = sanitizedText
      .replaceAll(REQUEST_HELPER_OPEN_TAG, '')
      .replaceAll(REQUEST_HELPER_CLOSE_TAG, '');
  }

  return [
    REQUEST_HELPER_INSTRUCTIONS,
    REQUEST_HELPER_OPEN_TAG,
    sanitizedText,
    REQUEST_HELPER_CLOSE_TAG,
  ].join('\n');
}

export function parseRequestHelperReply(raw: string): RequestHelperBrief | null {
  const firstBrace = raw.indexOf('{');
  const lastBrace = raw.lastIndexOf('}');

  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    return null;
  }

  try {
    const jsonText = raw.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(jsonText);
    const result = requestHelperBriefSchema.safeParse(parsed);

    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** The model's text goes into the system prompt, so a field may never start a line of its own. */
function onOneLine(text: string): string {
  return text.replaceAll(/[\s\u0085]+/gu, ' ').trim();
}

export function formatRequestHelperBlock(brief: RequestHelperBrief): string {
  const lines = [
    REQUEST_HELPER_BLOCK_HEADER,
    `language: ${onOneLine(brief.language)}`,
    `goal: ${onOneLine(brief.goal)}`,
    `deliverables: ${brief.deliverables.join(', ')}`,
    `needs web: ${brief.needsWeb ? 'yes' : 'no'}`,
    `needs files: ${brief.needsFiles ? 'yes' : 'no'}`,
  ];
  const question = brief.openQuestion ? [`open question: ${onOneLine(brief.openQuestion)}`] : [];
  return [...lines, ...question].join('\n');
}
