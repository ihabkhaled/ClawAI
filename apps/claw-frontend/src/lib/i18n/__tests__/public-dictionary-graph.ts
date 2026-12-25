/**
 * Reads the source of everything a public page renders and works out which
 * dictionary paths it names. Imports through an index file are followed by the
 * imported name, so a barrel does not drag its whole folder in.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import ts from 'typescript';

const SOURCE = resolve(__dirname, '../../..');
const ROOT_FILES = ['layout', 'providers', 'error', 'not-found', 'global-error'];
const EXTENSIONS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

const parsed = new Map<string, ts.SourceFile>();

const parse = (file: string): ts.SourceFile => {
  const known = parsed.get(file);
  if (known !== undefined) {
    return known;
  }
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  parsed.set(file, source);
  return source;
};

const find = (path: string): string | undefined =>
  EXTENSIONS.map((extension) => path + extension).find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );

const locate = (from: string, specifier: string): string | undefined => {
  if (specifier.startsWith('@/')) {
    return find(join(SOURCE, specifier.slice(2)));
  }
  return specifier.startsWith('.') ? find(resolve(dirname(from), specifier)) : undefined;
};

const declares = (statement: ts.Statement, name: string): boolean => {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.some((item) => item.name.getText() === name);
  }
  return (
    (ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement)) &&
    statement.name?.text === name
  );
};

/** The module behind `name` as exported by an index file. */
const behind = (barrel: string, name: string, seen = new Set<string>()): string | undefined => {
  if (seen.has(`${barrel}#${name}`)) {
    return undefined;
  }
  seen.add(`${barrel}#${name}`);
  const stars: string[] = [];
  for (const statement of parse(barrel).statements) {
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined) {
      const target = locate(barrel, (statement.moduleSpecifier as ts.StringLiteral).text);
      if (target === undefined) {
        continue;
      }
      const clause = statement.exportClause;
      if (clause === undefined) {
        stars.push(target);
      } else if (ts.isNamedExports(clause)) {
        const match = clause.elements.find((element) => element.name.text === name);
        if (match !== undefined) {
          return behind(target, (match.propertyName ?? match.name).text, seen) ?? target;
        }
      }
    } else if (declares(statement, name)) {
      return barrel;
    }
  }
  for (const target of stars) {
    const found = behind(target, name, seen);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
};

const importedFiles = (file: string): string[] => {
  const found: string[] = [];
  const add = (target: string | undefined): void => {
    if (target !== undefined) {
      found.push(target);
    }
  };
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined
    ) {
      const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
      if (clause?.isTypeOnly === true || (ts.isExportDeclaration(node) && node.isTypeOnly)) {
        return;
      }
      const target = locate(file, (node.moduleSpecifier as ts.StringLiteral).text);
      const bindings = ts.isImportDeclaration(node) ? clause?.namedBindings : node.exportClause;
      const isBarrel = target !== undefined && /index\.tsx?$/u.test(target);
      if (isBarrel && clause?.name === undefined && bindings && 'elements' in bindings) {
        for (const element of bindings.elements) {
          if (!element.isTypeOnly) {
            add(behind(target, (element.propertyName ?? element.name).text) ?? target);
          }
        }
      } else {
        add(target);
      }
      return;
    }
    const [argument] = ts.isCallExpression(node) ? node.arguments : [];
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      argument !== undefined &&
      ts.isStringLiteral(argument)
    ) {
      add(locate(file, argument.text));
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file));
  return found;
};

const sourceFilesUnder = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFilesUnder(path);
    }
    return /\.tsx?$/u.test(path) ? [path] : [];
  });

export function publicSourceFiles(): string[] {
  const seen = new Set<string>([
    ...ROOT_FILES.map((name) => join(SOURCE, 'app', `${name}.tsx`)),
    ...sourceFilesUnder(join(SOURCE, 'app', '(marketing)')),
  ]);
  const queue = [...seen];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    // The dictionaries themselves, and the list this walk produces.
    if (file.replaceAll('\\', '/').includes('/lib/i18n/')) {
      continue;
    }
    for (const next of importedFiles(file)) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen];
}

const visitAll = (files: string[], visit: (node: ts.Node, file: string) => void): void => {
  for (const file of files) {
    const walk = (node: ts.Node): void => {
      visit(node, file);
      ts.forEachChild(node, walk);
    };
    walk(parse(file));
  }
};

/** Every dot path of the dictionary the files name, a whole group written once. */
export function namedDictionaryPaths(
  files: string[],
  dictionary: Record<string, unknown>,
): string[] {
  const exact = new Set<string>();
  const prefixes = new Set<string>();
  const inDictionary = (text: string): boolean =>
    text.includes('.') && Object.hasOwn(dictionary, text.split('.')[0] ?? '');
  visitAll(files, (node) => {
    if (ts.isStringLiteralLike(node) && inDictionary(node.text)) {
      (node.text.endsWith('.') ? prefixes : exact).add(node.text);
    } else if (ts.isTemplateExpression(node) && inDictionary(node.head.text)) {
      prefixes.add(node.head.text);
    }
  });

  const prefixList = [...prefixes];
  const collect = (value: unknown, path: string): { all: boolean; paths: string[] } => {
    if (exact.has(path)) {
      return { all: true, paths: [path] };
    }
    if (typeof value !== 'object' || value === null) {
      const named = prefixList.some((prefix) => path.startsWith(prefix));
      return { all: named, paths: named ? [path] : [] };
    }
    const children = Object.entries(value).map(([name, child]) =>
      collect(child, `${path}.${name}`),
    );
    const all = children.length > 0 && children.every((child) => child.all);
    return { all, paths: all ? [path] : children.flatMap((child) => child.paths) };
  };

  return Object.entries(dictionary)
    .flatMap(([name, value]) => collect(value, name).paths)
    .sort((left, right) => (left < right ? -1 : 1));
}

/**
 * `t()` calls whose key the walk above cannot read: built from a variable, with
 * no written namespace. Each variable listed here holds a key that IS written out
 * somewhere, so its whole group is already included.
 */
export function unreadableKeyExpressions(files: string[]): string[] {
  const reviewed = new Set(['MARKETING_VIDEOS_KEY_PREFIX', 'base']);
  const unreadable: string[] = [];
  visitAll(files, (node, file) => {
    if (
      !ts.isCallExpression(node) ||
      !ts.isIdentifier(node.expression) ||
      node.expression.text !== 't'
    ) {
      return;
    }
    const [argument] = node.arguments;
    if (argument === undefined) {
      return;
    }
    const isUnreadableTemplate =
      ts.isTemplateExpression(argument) &&
      !argument.head.text.includes('.') &&
      !reviewed.has(argument.templateSpans[0]?.expression.getText() ?? '');
    const isConcatenation =
      ts.isBinaryExpression(argument) && argument.operatorToken.kind === ts.SyntaxKind.PlusToken;
    if (isUnreadableTemplate || isConcatenation) {
      unreadable.push(`${file.slice(SOURCE.length + 1)}: ${argument.getText()}`);
    }
  });
  return unreadable;
}
