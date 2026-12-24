import {
  PROJECT_CONTINUE_PROMPT,
  PROJECT_FILE_CLOSING,
  PROJECT_FILE_OPENING,
} from '../constants/writer-prompts.constants';
import type { ProjectDraft } from '../types/file-work.types';

/** The plan and the first files of a project answer, or null when there is no plan in it. */
export function readProjectDraft(answer: string): ProjectDraft | null {
  const frame = answer.search(/^[ \t]*<<<CLAW_FILE /mu);
  const head = frame === -1 ? answer : answer.slice(0, frame);
  const start = head.indexOf('{');
  const end = head.lastIndexOf('}');
  if (start === -1 || end < start) {
    return null;
  }
  const manifest = head.slice(start, end + 1);
  try {
    const files: unknown = Reflect.get(JSON.parse(manifest) as object, 'files');
    const paths = Array.isArray(files)
      ? files.flatMap((file: unknown) => {
          const path: unknown =
            typeof file === 'object' && file !== null ? Reflect.get(file, 'path') : undefined;
          return typeof path === 'string' ? [path] : [];
        })
      : [];
    return { manifest, files: paths, batch: frame === -1 ? '' : answer.slice(frame) };
  } catch {
    return null;
  }
}

/** Planned files that no batch holds from its opening line to its closing one. */
export function missingProjectFiles(
  files: readonly string[],
  batches: readonly string[],
): string[] {
  const whole = new Set(
    batches.flatMap((batch) => {
      const opened = new Set(
        [...batch.matchAll(PROJECT_FILE_OPENING)].map((match) => match[1]?.trim()),
      );
      return [...batch.matchAll(PROJECT_FILE_CLOSING)]
        .map((match) => match[1]?.trim())
        .filter((path) => opened.has(path));
    }),
  );
  return files.filter((path) => !whole.has(path));
}

/** Asks for the planned files that are still missing, and for nothing else. */
export function continueProjectPrompt(manifest: string, missing: readonly string[]): string {
  return PROJECT_CONTINUE_PROMPT.replace('{PLAN}', () => manifest).replace('{MISSING}', () =>
    missing.join(', '),
  );
}
