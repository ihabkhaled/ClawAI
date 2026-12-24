import {
  BINARY_CONTENT,
  BINARY_EXTENSIONS,
  ENV_EXAMPLE_NAME,
  ENV_FILE_NAME,
  EXTERNAL_URL,
  INSTALL_HOOKS,
  LOCKFILES,
  LOREM_PATTERN,
  PLACEHOLDER_PATTERNS,
  SECRET_ASSIGNMENT_KEY,
  SECRET_PATTERNS,
  YAML_LITERAL_PASSWORD,
} from '../constants/project-bundle.constants';
import { ProjectIssueKind } from '../enums/project.enum';
import type { ProjectIssue, ProjectOptions } from '../types/project.types';
import { htmlElements } from './html-walk.utility';
import { extensionOf, fileName } from './path-safety.utility';

/**
 * L0: what a model-written file may not be or hold. `base` is the same file before an edit: what the
 * user already had is theirs, so only new lines, hooks and forms are judged.
 */
export function contentIssues(
  path: string,
  content: string,
  options: ProjectOptions,
  base?: string,
): ProjectIssue[] {
  const written = base === undefined ? content : newLines(content, base);
  const name = fileName(path).toLowerCase();
  const extension = extensionOf(path);
  const kinds: ProjectIssueKind[] = [];
  if (BINARY_EXTENSIONS.has(extension) || BINARY_CONTENT.test(content)) {
    kinds.push(ProjectIssueKind.BINARY);
  }
  if (LOCKFILES.has(name)) {
    kinds.push(ProjectIssueKind.LOCKFILE);
  }
  if (
    PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(written)) ||
    (options.allowLorem !== true && LOREM_PATTERN.test(written))
  ) {
    kinds.push(ProjectIssueKind.PLACEHOLDER);
  }
  if (holdsSecret(name, extension, written, base)) {
    kinds.push(ProjectIssueKind.SECRET);
  }
  if ((extension === 'html' || extension === 'htm') && postsPasswordAway(content, base)) {
    kinds.push(ProjectIssueKind.CREDENTIAL_FORM);
  }
  const issues: ProjectIssue[] = kinds.map((kind) => ({ kind, path }));
  if (name === 'package.json' && options.allowInstallHooks !== true) {
    issues.push(
      ...newInstallHooks(content, base).map((hook) => ({
        kind: ProjectIssueKind.INSTALL_HOOK,
        path,
        detail: hook,
      })),
    );
  }
  return issues;
}

export function installHooks(packageJson: string): string[] {
  return [...hookCommands(packageJson).keys()];
}

/** Install hooks the edit added or rewrote; without a base file, all of them. */
function newInstallHooks(packageJson: string, base: string | undefined): string[] {
  const before = hookCommands(base ?? '');
  return [...hookCommands(packageJson)]
    .filter(([hook, command]) => before.get(hook) !== command)
    .map(([hook]) => hook);
}

/** Each install hook with its command, as JSON text. */
function hookCommands(packageJson: string): Map<string, string> {
  try {
    const parsed: unknown = JSON.parse(packageJson);
    const scripts =
      typeof parsed === 'object' && parsed !== null && 'scripts' in parsed ? parsed.scripts : null;
    const entries = typeof scripts === 'object' && scripts !== null ? Object.entries(scripts) : [];
    const commands = new Map(entries.map(([name, value]) => [name, JSON.stringify(value)]));
    return new Map(
      INSTALL_HOOKS.flatMap((hook) => {
        const command = commands.get(hook);
        return command === undefined ? [] : [[hook, command] as const];
      }),
    );
  } catch {
    // A package.json that does not parse is reported by the syntax check.
    return new Map();
  }
}

/** The lines of `content` that `base` does not have, whatever their indentation. */
function newLines(content: string, base: string): string {
  const known = new Set(base.split('\n').map((line) => line.trim()));
  return content
    .split('\n')
    .filter((line) => !known.has(line.trim()))
    .join('\n');
}

/** A key of a known shape that the user's own file did not hold already. */
function holdsNewKey(content: string, base: string | undefined): boolean {
  return SECRET_PATTERNS.some((pattern) =>
    // eslint-disable-next-line security/detect-non-literal-regexp -- our own constant, made global
    [...content.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))].some(
      ([key]) => base?.includes(key) !== true,
    ),
  );
}

function holdsSecret(
  name: string,
  extension: string,
  content: string,
  base: string | undefined,
): boolean {
  if (holdsNewKey(content, base)) {
    return true;
  }
  if (ENV_EXAMPLE_NAME.test(name)) {
    return content.split('\n').some(filledSecret);
  }
  if (ENV_FILE_NAME.test(name)) {
    // A new .env is refused whole; the user's own may change, but gains no key from a model.
    return base === undefined || content.split('\n').some(filledSecret);
  }
  return (extension === 'yml' || extension === 'yaml') && YAML_LITERAL_PASSWORD.test(content);
}

function filledSecret(line: string): boolean {
  const equals = line.indexOf('=');
  if (equals === -1 || line.trimStart().startsWith('#')) {
    return false;
  }
  const value = line.slice(equals + 1).trim();
  return (
    SECRET_ASSIGNMENT_KEY.test(line.slice(0, equals).trim()) &&
    value !== '' &&
    value !== '""' &&
    value !== "''"
  );
}

/** A password field in a form that sends to another site is a credential harvester. */
function postsPasswordAway(content: string, base: string | undefined): boolean {
  const known = new Set(base === undefined ? [] : awayTargets(base));
  return awayTargets(content).some((target) => !known.has(target));
}

/** Other sites a page with a password field sends its forms to. */
function awayTargets(content: string): string[] {
  const elements = htmlElements(content);
  const asksPassword = elements.some(
    (element) => element.tag === 'input' && element.attrs.get('type')?.toLowerCase() === 'password',
  );
  const actions = elements.flatMap((element) =>
    element.tag === 'form' ? [element.attrs.get('action') ?? ''] : [],
  );
  return asksPassword ? actions.filter((action) => EXTERNAL_URL.test(action)) : [];
}
