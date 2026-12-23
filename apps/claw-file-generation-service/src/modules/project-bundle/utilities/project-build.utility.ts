import { LimitUnit } from '../../../common/enums';
import {
  EMPTY_ALLOWED_NAMES,
  RTL_DECLARATION,
  SCRIPT_EXTENSIONS,
} from '../constants/project-bundle.constants';
import { PROJECT_REASON_ERROR_CODE } from '../constants/project-reason.constants';
import { ProjectIssueKind, ProjectReason } from '../enums/project.enum';
import { ProjectError } from '../errors/project.error';
import type {
  FramedFiles,
  ProjectIssue,
  ProjectManifest,
  ProjectOptions,
  ProjectReport,
  ProjectRequest,
  ProjectResult,
} from '../types/project.types';
import { contentIssues, installHooks } from './content-safety.utility';
import { parseFramedFiles } from './frame-parse.utility';
import { parseProjectManifest } from './manifest-parse.utility';
import { extensionOf, fileName, pathIssues } from './path-safety.utility';
import { referenceIssues } from './reference-check.utility';
import { syntaxProblem } from './syntax-check.utility';
import { packAndReopen } from './zip-pack.utility';
import { readProjectZip } from './zip-read.utility';

/**
 * A verified ZIP, or nothing. Levels L0 to L3 of spec projects.md 3.4: complete and safe, parsed,
 * links checked, archive reopened. Nothing is installed or run.
 */
export async function buildProjectBundle(request: ProjectRequest): Promise<ProjectResult> {
  try {
    return await build(request);
  } catch (error: unknown) {
    if (!(error instanceof ProjectError)) {
      throw error;
    }
    return {
      ok: false,
      reason: error.reason,
      errorCode: PROJECT_REASON_ERROR_CODE[error.reason],
      params: error.params,
      issues: error.issues,
    };
  }
}

async function build(request: ProjectRequest): Promise<ProjectResult> {
  const { limits, baseZip } = request;
  const editing = baseZip !== undefined;
  if (!limits.enabled || (editing && !limits.editEnabled)) {
    throw new ProjectError(ProjectReason.DISABLED);
  }
  const responseBytes = request.batches.reduce(
    (sum, batch) => sum + Buffer.byteLength(batch, 'utf8'),
    0,
  );
  if (responseBytes > limits.maxResponseBytes) {
    throw ProjectError.limit(limits.maxResponseBytes, responseBytes, LimitUnit.BYTES);
  }
  const manifest = parseProjectManifest(request.manifestText, limits);
  if (!editing && (manifest.files.length === 0 || manifest.delete.length > 0)) {
    throw new ProjectError(ProjectReason.MANIFEST_INVALID);
  }
  const framed = parseFramedFiles(request.batches);
  assertComplete(manifest, framed);
  const base = editing ? await readProjectZip(baseZip, limits) : new Map<string, Buffer>();
  const tree = mergedTree(base, manifest, framed);
  const totalBytes = assertWithinLimits(tree, request);
  const report = verify(manifest, framed, tree, base, request.options ?? {});
  const zip = await packAndReopen(tree);
  if (zip.length > limits.maxZipBytes) {
    throw ProjectError.limit(limits.maxZipBytes, zip.length, LimitUnit.BYTES);
  }
  return { ok: true, zip, report: { ...report, totalBytes, zipBytes: zip.length } };
}

function mergedTree(
  base: ReadonlyMap<string, Buffer>,
  manifest: ProjectManifest,
  framed: FramedFiles,
): Map<string, Buffer> {
  const tree = new Map(base);
  for (const path of manifest.delete) {
    if (!tree.delete(path)) {
      throw new ProjectError(ProjectReason.MANIFEST_INVALID, { files: path });
    }
  }
  for (const [path, content] of framed.files) {
    tree.set(path, Buffer.from(content, 'utf8'));
  }
  return tree;
}

/** L0: every declared file arrived, closed and filled, and nothing else did. */
function assertComplete(manifest: ProjectManifest, framed: FramedFiles): void {
  const declared = new Set(manifest.files.map((file) => file.path));
  const issues: ProjectIssue[] = [];
  for (const file of manifest.files) {
    const content = framed.files.get(file.path);
    const mayBeEmpty = file.allowEmpty || EMPTY_ALLOWED_NAMES.has(fileName(file.path));
    if (content === undefined) {
      const kind = framed.unclosed.includes(file.path)
        ? ProjectIssueKind.UNCLOSED
        : ProjectIssueKind.MISSING;
      issues.push({ kind, path: file.path });
    } else if (content.trim() === '' && !mayBeEmpty) {
      issues.push({ kind: ProjectIssueKind.EMPTY, path: file.path });
    }
  }
  for (const path of framed.files.keys()) {
    if (!declared.has(path)) {
      issues.push({ kind: ProjectIssueKind.UNDECLARED, path });
    }
  }
  if (issues.length > 0) {
    throw new ProjectError(ProjectReason.INCOMPLETE, { files: names(issues) }, issues);
  }
}

function assertWithinLimits(tree: Map<string, Buffer>, request: ProjectRequest): number {
  const { limits } = request;
  if (tree.size > limits.maxFiles) {
    throw ProjectError.limit(limits.maxFiles, tree.size, LimitUnit.FILES);
  }
  const bad = pathIssues([...tree.keys()], limits);
  if (bad.length > 0) {
    throw new ProjectError(ProjectReason.UNSAFE_PATH, { files: names(bad) }, bad);
  }
  let total = 0;
  for (const [path, content] of tree) {
    if (content.length > limits.maxFileBytes) {
      throw new ProjectError(ProjectReason.TOO_LARGE, {
        limit: limits.maxFileBytes,
        got: content.length,
        what: LimitUnit.BYTES,
        files: path,
      });
    }
    total += content.length;
  }
  if (total > limits.maxTotalBytes) {
    throw ProjectError.limit(limits.maxTotalBytes, total, LimitUnit.BYTES);
  }
  return total;
}

/** Links that were fine before the edit and are broken after it, or every broken link of a new project. */
function newReferenceIssues(
  issues: readonly ProjectIssue[],
  base: ReadonlyMap<string, string>,
  runCommands: readonly string[],
): ProjectIssue[] {
  const keyOf = ({ kind, path, detail }: ProjectIssue): string =>
    JSON.stringify([kind, path, detail]);
  const known =
    base.size === 0 ? new Set() : new Set(referenceIssues(base, runCommands).issues.map(keyOf));
  return issues.filter((issue) => !known.has(keyOf(issue)));
}

/** A loop, not `push(...items)`: a file can hold more problems than a call takes arguments. */
function appendAll<T>(target: T[], items: readonly T[]): void {
  for (const item of items) {
    target.push(item);
  }
}

function asTexts(tree: ReadonlyMap<string, Buffer>): Map<string, string> {
  return new Map([...tree].map(([path, content]) => [path, content.toString('utf8')]));
}

/**
 * L0 to L2. On an edit only what changed is judged: whatever was in the project before is the user's
 * own, broken link, script or password line included.
 */
function verify(
  manifest: ProjectManifest,
  framed: FramedFiles,
  tree: ReadonlyMap<string, Buffer>,
  base: ReadonlyMap<string, Buffer>,
  options: ProjectOptions,
): Omit<ProjectReport, 'totalBytes' | 'zipBytes'> {
  const editing = base.size > 0;
  const texts = asTexts(tree);
  const before = asTexts(base);
  const judged = [...framed.files.keys()];
  const issues: ProjectIssue[] = [];
  const parsed: string[] = [];
  const notChecked: string[] = [];
  for (const path of judged) {
    const content = texts.get(path) ?? '';
    const old = before.get(path);
    appendAll(issues, contentIssues(path, content, options, old));
    const problem = content.trim() === '' ? undefined : syntaxProblem(path, content);
    // A file that did not parse before the edit is not the edit's fault, and is not called parsed.
    const wasBroken = typeof problem === 'string' && old !== undefined;
    if (problem === undefined || (wasBroken && typeof syntaxProblem(path, old) === 'string')) {
      notChecked.push(path);
    } else if (problem === null) {
      parsed.push(path);
    } else {
      issues.push({ kind: ProjectIssueKind.SYNTAX, path, detail: problem });
    }
    if (options.rtl === true && /\.html?$/iu.test(path) && !RTL_DECLARATION.test(content)) {
      issues.push({ kind: ProjectIssueKind.NOT_RTL, path });
    }
  }
  const references = referenceIssues(texts, manifest.runCommands);
  appendAll(issues, newReferenceIssues(references.issues, before, manifest.runCommands));
  if (options.offline === true) {
    issues.push(
      ...references.externalAssets.map((url) => ({
        kind: ProjectIssueKind.EXTERNAL_ASSET,
        path: url,
      })),
    );
  }
  if (!editing && ![...tree.keys()].some((path) => fileName(path).toLowerCase() === 'readme.md')) {
    issues.push({ kind: ProjectIssueKind.NO_README, path: 'README.md' });
  }
  if (!tree.has(manifest.entry)) {
    issues.push({ kind: ProjectIssueKind.NO_ENTRY, path: manifest.entry });
  }
  assertNoIssues(issues);
  return {
    files: [...tree.keys()].sort(),
    parsed,
    notChecked,
    scripts: judged.filter((path) => SCRIPT_EXTENSIONS.has(extensionOf(path))),
    installHooks: judged
      .filter((path) => fileName(path) === 'package.json')
      .flatMap((path) => installHooks(texts.get(path) ?? '')),
    externalAssets: references.externalAssets,
    changed: judged.filter((path) => base.has(path)),
    added: editing ? judged.filter((path) => !base.has(path)) : [],
    deleted: manifest.delete,
  };
}

function assertNoIssues(issues: ProjectIssue[]): void {
  if (issues.length === 0) {
    return;
  }
  const unsafe = issues.some(
    (issue) =>
      issue.kind === ProjectIssueKind.CREDENTIAL_FORM ||
      issue.kind === ProjectIssueKind.INSTALL_HOOK,
  );
  throw new ProjectError(
    unsafe ? ProjectReason.REFUSED_UNSAFE : ProjectReason.VERIFY_FAILED,
    { check: issues[0]?.kind ?? '', files: names(issues) },
    issues,
  );
}

function names(issues: readonly ProjectIssue[]): string {
  return [...new Set(issues.map((issue) => issue.path))].join(', ');
}
