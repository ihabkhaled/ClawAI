import { isBuiltin } from 'node:module';
import { posix } from 'node:path';

import postcss, { type Root } from 'postcss';
import ts from 'typescript';

import {
  BUILD_OUTPUT_PREFIX,
  COMMAND_FILE_EXTENSION,
  COMMAND_SEPARATOR,
  EXTENSION_MANIFEST_FILE,
  EXTERNAL_URL,
  HOST_PROVIDED_MODULES,
  IMPORT_RESOLUTION_SUFFIXES,
  NODE_EXTENSIONS,
  PRODUCT_NAME,
  UNDECLARABLE_IMPORT_PREFIXES,
  URL_SCHEME,
  WEB_ROOTS,
} from '../constants/project-bundle.constants';
import { ProjectIssueKind } from '../enums/project.enum';
import type {
  PackageManifest,
  ProjectIssue,
  ProjectReference,
  ReferenceContext,
} from '../types/project.types';
import { buildOutputs, isBuildOutput } from './build-output.utility';
import { htmlElements } from './html-walk.utility';
import { extensionOf, fileName } from './path-safety.utility';

/** L2: relative references exist, imports are declared, run commands name real files. */
export function referenceIssues(
  files: ReadonlyMap<string, string>,
  runCommands: readonly string[],
): { issues: ProjectIssue[]; externalAssets: string[] } {
  const issues: ProjectIssue[] = [];
  const external = new Set<string>();
  const manifests = packageManifests(files);
  const commands = [...manifests.flatMap((manifest) => manifest.scripts), ...runCommands];
  const outputs = buildOutputs(files, commands);
  const context: ReferenceContext = { files, outputs, issues, external };
  const hasImportMap = [...files.values()].some((content) => content.includes('"importmap"'));
  for (const [path, content] of files) {
    const extension = extensionOf(path);
    if (extension === 'html' || extension === 'htm' || extension === 'css') {
      const references = extension === 'css' ? cssReferences(content) : htmlReferences(content);
      for (const target of references) {
        checkAsset({ from: path, target }, context);
      }
    } else if (NODE_EXTENSIONS.has(extension)) {
      checkImports(path, content, files, manifests, hasImportMap, issues);
    } else if (extension === 'py') {
      checkPythonImports(path, content, files, issues);
    }
  }
  for (const manifest of manifests) {
    checkCommands(manifest.path, manifest.scripts, manifest.folder, context);
  }
  checkCommands('(run commands)', runCommands, '', context);
  checkExtensionManifest(context);
  return { issues, externalAssets: [...external] };
}

function broken(from: string, target: string): ProjectIssue {
  return { kind: ProjectIssueKind.BROKEN_LINK, path: from, detail: target };
}

function join(from: string, target: string): string {
  return posix.normalize(posix.join(posix.dirname(from), target));
}

function htmlReferences(content: string): string[] {
  const references: string[] = [];
  for (const { tag, attrs } of htmlElements(content)) {
    const link = tag === 'a' || tag === 'link' || tag === 'area' ? attrs.get('href') : undefined;
    for (const value of [link, attrs.get('src')]) {
      // A page link without an extension is a route, not a file.
      if (value !== undefined && !(tag === 'a' && !value.includes('.'))) {
        references.push(value);
      }
    }
  }
  return references;
}

function cssReferences(content: string): string[] {
  const references: string[] = [];
  let root: Root;
  try {
    root = postcss.parse(content);
  } catch {
    // The syntax check reports it.
    return references;
  }
  root.walkAtRules('import', (rule) => {
    const quoted = /^["']([^"']+)["']/u.exec(rule.params)?.[1];
    if (quoted !== undefined) {
      references.push(quoted);
    }
    pushAll(references, urlValues(rule.params));
  });
  root.walkDecls((declaration) => {
    pushAll(references, urlValues(declaration.value));
  });
  return references;
}

/** A loop, not `push(...items)`: a style rule can hold more addresses than a call takes arguments. */
function pushAll(target: string[], items: readonly string[]): void {
  for (const item of items) {
    target.push(item);
  }
}

function urlValues(value: string): string[] {
  return value
    .split('url(')
    .slice(1)
    .map((part) => part.slice(0, part.indexOf(')')).replaceAll(/["']/gu, '').trim());
}

function checkAsset(
  { from, target }: ProjectReference,
  { files, outputs, issues, external }: ReferenceContext,
): void {
  if (EXTERNAL_URL.test(target)) {
    external.add(target);
    return;
  }
  const bare = target.split(/[?#]/u)[0] ?? '';
  if (bare === '' || URL_SCHEME.test(bare) || bare.includes('{') || bare.includes('<%')) {
    return;
  }
  let decoded = bare;
  try {
    decoded = decodeURIComponent(bare);
  } catch {
    // Keep the raw text of a badly escaped link.
  }
  const candidates = decoded.startsWith('/')
    ? WEB_ROOTS.map((root) => `${root}${decoded.slice(1)}`)
    : [join(from, decoded), `public/${decoded}`, `static/${decoded}`];
  const found = candidates.some(
    (candidate) =>
      candidate === '' ||
      candidate === '.' ||
      files.has(candidate) ||
      files.has(posix.join(candidate, 'index.html')),
  );
  const isRoute = decoded.startsWith('/') && !posix.basename(decoded).includes('.');
  const isBuilt = candidates.some((candidate) => isBuildOutput(candidate, outputs, files));
  if (!found && !isRoute && !isBuilt) {
    issues.push(broken(from, target));
  }
}

function packageManifests(files: ReadonlyMap<string, string>): PackageManifest[] {
  const manifests: PackageManifest[] = [];
  for (const [path, content] of files) {
    if (fileName(path) !== 'package.json') {
      continue;
    }
    try {
      const parsed = JSON.parse(content) as Record<string, unknown>;
      const names = [
        'dependencies',
        'devDependencies',
        'peerDependencies',
        'optionalDependencies',
      ].flatMap((key) => Object.keys((Reflect.get(parsed, key) ?? {}) as Record<string, unknown>));
      if (typeof parsed['name'] === 'string') {
        names.push(parsed['name']);
      }
      manifests.push({
        path,
        folder: path.slice(0, -'package.json'.length),
        declared: new Set(names),
        scripts: Object.values((parsed['scripts'] ?? {}) as Record<string, unknown>).map(String),
      });
    } catch {
      // The syntax check reports it.
    }
  }
  return manifests;
}

function checkImports(
  path: string,
  content: string,
  files: ReadonlyMap<string, string>,
  manifests: readonly PackageManifest[],
  hasImportMap: boolean,
  issues: ProjectIssue[],
): void {
  const declared = manifests.filter((manifest) => path.startsWith(manifest.folder));
  for (const { fileName: specifier } of ts.preProcessFile(content, true, true).importedFiles) {
    if (specifier.startsWith('.') || specifier.startsWith('/')) {
      const bare = specifier.split('?')[0] ?? '';
      const base = bare.startsWith('/') ? bare.slice(1) : join(path, bare);
      if (!resolvesImport(base, files)) {
        issues.push(broken(path, specifier));
      }
    } else if (isDeclarable(specifier)) {
      const parts = specifier.split('/');
      const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? '');
      if (!hasImportMap && !declared.some((manifest) => manifest.declared.has(name))) {
        issues.push({ kind: ProjectIssueKind.UNDECLARED_PACKAGE, path, detail: name });
      }
    }
  }
}

function isDeclarable(specifier: string): boolean {
  return (
    !isBuiltin(specifier) &&
    !HOST_PROVIDED_MODULES.has(specifier) &&
    !UNDECLARABLE_IMPORT_PREFIXES.some((prefix) => specifier.startsWith(prefix))
  );
}

function resolvesImport(base: string, files: ReadonlyMap<string, string>): boolean {
  const clean = base.endsWith('/') ? base.slice(0, -1) : base;
  // TypeScript ESM writes './x.js' for x.ts.
  const stems = [clean, clean.replace(/\.[cm]?jsx?$/u, '')];
  return stems.some((stem) =>
    IMPORT_RESOLUTION_SUFFIXES.some((suffix) =>
      files.has(stem === '.' ? suffix.slice(1) : `${stem}${suffix}`),
    ),
  );
}

/** Relative imports only: a pip name often differs from the import name, so names are not judged. */
function checkPythonImports(
  path: string,
  content: string,
  files: ReadonlyMap<string, string>,
  issues: ProjectIssue[],
): void {
  for (const line of content.split('\n')) {
    const match = /^\s{0,40}from (\.{1,10})([A-Za-z0-9_.]+) import /u.exec(line);
    if (match === null) {
      continue;
    }
    const [, dots = '', module = ''] = match;
    const target = join(path, `${'../'.repeat(dots.length - 1)}${module.replaceAll('.', '/')}`);
    if (!files.has(`${target}.py`) && !files.has(`${target}/__init__.py`)) {
      issues.push(broken(path, `${dots}${module}`));
    }
  }
}

function checkCommands(
  from: string,
  commands: readonly string[],
  folder: string,
  { files, outputs, issues }: ReferenceContext,
): void {
  const names = new Set([...files.keys()].map(fileName));
  for (const token of commands.flatMap((command) => command.split(COMMAND_SEPARATOR))) {
    const skip =
      !COMMAND_FILE_EXTENSION.test(token) ||
      PRODUCT_NAME.test(token) ||
      BUILD_OUTPUT_PREFIX.test(token) ||
      isBuildOutput(token, outputs, files) ||
      token.startsWith('-') ||
      token.includes('*') ||
      token.includes('://');
    // A command may run from a sub-folder, so the bare name may sit anywhere.
    if (
      !skip &&
      !files.has(posix.normalize(`${folder}${token}`)) &&
      !names.has(posix.basename(token))
    ) {
      issues.push(broken(from, token));
    }
  }
}

/** A browser extension manifest must name only files that exist. */
function checkExtensionManifest({ files, outputs, issues }: ReferenceContext): void {
  for (const [path, content] of files) {
    if (fileName(path) !== 'manifest.json' || !content.includes('"manifest_version"')) {
      continue;
    }
    const pending: unknown[] = [];
    try {
      pending.push(JSON.parse(content));
    } catch {
      continue;
    }
    while (pending.length > 0) {
      const value = pending.pop();
      if (typeof value === 'object' && value !== null) {
        for (const child of Object.values(value)) {
          pending.push(child);
        }
      } else if (
        typeof value === 'string' &&
        EXTENSION_MANIFEST_FILE.test(value) &&
        !files.has(join(path, value)) &&
        !isBuildOutput(join(path, value), outputs, files)
      ) {
        issues.push(broken(path, value));
      }
    }
  }
}
