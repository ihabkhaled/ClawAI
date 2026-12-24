import { XMLValidator } from 'fast-xml-parser';
import { parse as parseHtml } from 'parse5';
import postcss from 'postcss';
import { parse as parseToml } from 'smol-toml';
import ts from 'typescript';
import { parseAllDocuments } from 'yaml';

import {
  FATAL_HTML_ERRORS,
  NODE_EXTENSIONS,
  SCRIPT_FULL_CHECK_MAX_STATEMENTS,
} from '../constants/project-bundle.constants';
import type { ParsedScript } from '../types/project.types';
import { extensionOf, fileName } from './path-safety.utility';

/**
 * L1: parses one file without running it. `undefined` = no parser for this language, which is
 * reported as "not checked", never as passed. `null` = it parses; a string = the error.
 */
export function syntaxProblem(path: string, content: string): string | null | undefined {
  const extension = extensionOf(path);
  try {
    return NODE_EXTENSIONS.has(extension)
      ? scriptProblem(path, content)
      : dataProblem(fileName(path).toLowerCase(), extension, content);
  } catch (error: unknown) {
    // Parser exceptions include stack overflows on hostile nesting.
    return error instanceof Error ? (error.message.split('\n')[0] ?? 'parse error') : 'parse error';
  }
}

function dataProblem(name: string, extension: string, content: string): string | null | undefined {
  switch (extension) {
    case 'json':
      // tsconfig and editor settings allow comments and trailing commas.
      if (name.startsWith('tsconfig') || name.startsWith('jsconfig') || name.startsWith('.')) {
        return ts.parseConfigFileTextToJson(name, content).error === undefined ? null : 'bad JSON';
      }
      JSON.parse(content);
      return null;
    case 'yml':
    case 'yaml':
      return parseAllDocuments(content).flatMap((document) => document.errors)[0]?.message ?? null;
    case 'toml':
      parseToml(content);
      return null;
    case 'css':
      postcss.parse(content);
      return null;
    case 'xml':
    case 'svg': {
      const result = XMLValidator.validate(content);
      return result === true ? null : result.err.msg;
    }
    case 'html':
    case 'htm':
      return htmlProblem(content);
    default:
      return undefined;
  }
}

function scriptProblem(path: string, content: string): string | null {
  const scriptName = path.endsWith('.d.ts') ? `${path.slice(0, -'.d.ts'.length)}.ts` : path;
  // The parse alone is linear, and is what a hostile file cannot slow down.
  const parsed = ts.createSourceFile(scriptName, content, ts.ScriptTarget.ESNext) as ParsedScript;
  const broken = parsed.parseDiagnostics[0];
  if (broken !== undefined) {
    return ts.flattenDiagnosticMessageText(broken.messageText, ' ');
  }
  if (parsed.statements.length > SCRIPT_FULL_CHECK_MAX_STATEMENTS) {
    return null;
  }
  const { diagnostics } = ts.transpileModule(content, {
    fileName: scriptName,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
    },
  });
  const first = diagnostics?.[0];
  return first === undefined ? null : ts.flattenDiagnosticMessageText(first.messageText, ' ');
}

function htmlProblem(content: string): string | null {
  let problem: string | null = null;
  parseHtml(content, {
    onParseError: (error) => {
      if (FATAL_HTML_ERRORS.has(error.code)) {
        problem ??= error.code;
      }
    },
  });
  return problem;
}
