import type { FileErrorCode } from '@claw/shared-types';
import type ts from 'typescript';
import type { z } from 'zod';

import type { ProjectIssueKind, ProjectReason } from '../enums/project.enum';
import type { projectManifestSchema } from '../schema/project-manifest.schema';
import type { projectBundleSettings } from '../settings/project-bundle.settings';

type Settings = typeof projectBundleSettings.settings;

export type ProjectLimits = {
  [Name in keyof Settings]: Settings[Name]['default'] extends boolean ? boolean : number;
};

export type ProjectManifest = z.infer<typeof projectManifestSchema>;

export type ProjectOptions = {
  /** Every HTML page must declare dir="rtl". */
  rtl?: boolean;
  /** No external URL may be referenced. */
  offline?: boolean;
  /** Lorem ipsum was asked for. */
  allowLorem?: boolean;
  /** package.json install hooks were asked for; they are listed in the report. */
  allowInstallHooks?: boolean;
};

export type ProjectIssue = { kind: ProjectIssueKind; path: string; detail?: string };

export type ProjectTree = ReadonlyMap<string, Buffer>;

export type FramedFiles = { files: Map<string, string>; unclosed: string[] };

export type HtmlElement = { tag: string; attrs: Map<string, string> };

export type PackageManifest = {
  path: string;
  folder: string;
  declared: Set<string>;
  scripts: string[];
};

export type BuildOutputs = { hasBuild: boolean; files: Set<string>; folders: string[] };

/** Everything the link checks read; one per project. */
export type ReferenceContext = {
  files: ReadonlyMap<string, string>;
  outputs: BuildOutputs;
  issues: ProjectIssue[];
  external: Set<string>;
};

export type ProjectReference = { from: string; target: string };

export type ProjectReport = {
  files: string[];
  totalBytes: number;
  zipBytes: number;
  /** Files whose syntax was parsed. */
  parsed: string[];
  /** Files in a language this service has no parser for. Never reported as passed. */
  notChecked: string[];
  scripts: string[];
  installHooks: string[];
  externalAssets: string[];
  changed: string[];
  added: string[];
  deleted: string[];
};

export type ProjectFailure = {
  ok: false;
  reason: ProjectReason;
  errorCode: FileErrorCode;
  params: Record<string, string | number>;
  /** Names the files; the chat re-asks for `missing`, `unclosed` and `empty` ones. */
  issues: ProjectIssue[];
};

export type ProjectResult = { ok: true; zip: Uint8Array; report: ProjectReport } | ProjectFailure;

export type ProjectRequest = {
  /** The model's manifest as raw JSON text. */
  manifestText: string;
  /** Raw framed batch answers, oldest first; a later closed file replaces an earlier one. */
  batches: readonly string[];
  /** An existing, already scanned ZIP to edit. */
  baseZip?: Uint8Array | undefined;
  options?: ProjectOptions | undefined;
  limits: ProjectLimits;
};

/** A parsed script with the syntax errors the parser itself found: the compiler keeps them there. */
export type ParsedScript = ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] };
