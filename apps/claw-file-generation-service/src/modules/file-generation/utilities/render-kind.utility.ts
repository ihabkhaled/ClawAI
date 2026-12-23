import { FileFormat, resolveFileFormat } from '@claw/shared-types';

import { FileGenerationKind, type FileFormat as JobFormat } from '../../../generated/prisma';
import { supportsNiche } from '../../niche-formats';
import { GENERATE_MAX_CONTENT_CHARS } from '../constants/file-asset.constants';
import {
  DEFAULT_KIND_ORDER,
  KIND_FORMATS,
  TEXT_NICHE_FORMATS,
} from '../constants/render-kind.constants';
import { type RenderRequestFields } from '../types/file-generation.types';
import { type RenderOptions } from '../types/file-render-job.types';

/** The database spells a format in capitals, the shared file contract in lower case. */
export function contractFormat(format: JobFormat): FileFormat {
  const shared = resolveFileFormat(format);
  if (shared === null) {
    throw new Error(`No contract format for ${format}`);
  }
  return shared;
}

function writes(kind: FileGenerationKind, format: JobFormat): boolean {
  const { [kind]: formats } = KIND_FORMATS;
  return formats.includes(format);
}

/** The renderer of a format that names none. */
export function defaultKindOf(format: JobFormat): FileGenerationKind | null {
  return DEFAULT_KIND_ORDER.find((kind) => writes(kind, format)) ?? null;
}

export function kindOf({
  kind,
  format,
}: Pick<RenderRequestFields, 'kind' | 'format'>): FileGenerationKind {
  return kind ?? defaultKindOf(format) ?? FileGenerationKind.DOCUMENT;
}

/** Text becomes EPUB, ODT or RTF as it is; every other niche format is written from a JSON spec. */
export function contentFormatOf({
  format,
  contentFormat,
}: Pick<RenderRequestFields, 'format' | 'contentFormat'>): FileFormat {
  return contentFormat ?? (TEXT_NICHE_FORMATS.includes(format) ? FileFormat.MD : FileFormat.JSON);
}

/**
 * Why this request can reach no renderer, or null. Checked before a job exists, so an unknown pair is
 * refused at the door and never written as something else.
 */
export function renderRequestIssue(
  body: RenderRequestFields,
): { message: string; path: string[] } | null {
  const { content, format, project, sourceFileId, targetLanguage } = body;
  const kind = kindOf(body);
  if (!writes(kind, format)) {
    return {
      message: 'UNSUPPORTED_FORMAT: this kind of file has no such format',
      path: ['format'],
    };
  }
  if (sourceFileId !== undefined && kind === FileGenerationKind.DOCUMENT) {
    return {
      message: 'A document is written from content, not from a file',
      path: ['sourceFileId'],
    };
  }
  const readsOneSource =
    kind === FileGenerationKind.NICHE || kind === FileGenerationKind.TRANSLATION;
  if (sourceFileId !== undefined && readsOneSource !== (content === '')) {
    return readsOneSource
      ? { message: 'Send content or a source file, not both', path: ['content'] }
      : { message: 'The spec or manifest is missing', path: ['content'] };
  }
  if (
    kind === FileGenerationKind.NICHE &&
    sourceFileId === undefined &&
    !supportsNiche(contentFormatOf(body), null, contractFormat(format))
  ) {
    return { message: 'UNSUPPORTED_FORMAT: not from this content', path: ['contentFormat'] };
  }
  if ((kind === FileGenerationKind.TRANSLATION) !== (targetLanguage !== undefined)) {
    return { message: 'A target language goes with a translation', path: ['targetLanguage'] };
  }
  if ((kind === FileGenerationKind.PROJECT) !== (project !== undefined)) {
    return { message: 'Project files go with a project', path: ['project'] };
  }
  // One budget, so the JSON body limit holds the largest project too.
  const total = (project?.batches ?? []).reduce((sum, batch) => sum + batch.length, content.length);
  return total > GENERATE_MAX_CONTENT_CHARS
    ? { message: 'The project text is too long', path: ['project', 'batches'] }
    : null;
}

/** The options stored on the job row; undefined when the renderer needs none. */
export function renderOptionsOf(params: RenderRequestFields): RenderOptions | undefined {
  const { sourceFileId, targetLanguage, project } = params;
  const options: RenderOptions = {
    ...(kindOf(params) === FileGenerationKind.NICHE
      ? { contentFormat: contentFormatOf(params) }
      : {}),
    ...(sourceFileId === undefined ? {} : { sourceFileId }),
    ...(targetLanguage === undefined ? {} : { targetLanguage }),
    ...(project === undefined ? {} : { project }),
  };
  return Object.keys(options).length === 0 ? undefined : options;
}

/** A title a model wrote inside its JSON spec or manifest. */
export function specTitle(content: string): string {
  if (!content.trimStart().startsWith('{')) {
    return '';
  }
  try {
    const title: unknown = Reflect.get(JSON.parse(content) as object, 'title');
    return typeof title === 'string' ? title : '';
  } catch {
    return '';
  }
}
