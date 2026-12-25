import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Guard: nothing the billing, pricing, plan and usage pages reach may format a date or a number
 * without the app language. The browser's own language is not the app's (a German page showed
 * "1/6/2027, 6:00:06 AM" and "50,000").
 */
const SRC = path.resolve(__dirname, '../..');
const PAGES = [
  'app/(portal)/billing',
  'app/(portal)/plan',
  'app/(portal)/usage',
  'app/(marketing)/pricing',
];

const UNLOCALISED: readonly RegExp[] = [
  /\.toLocale(?:Date|Time)?String\(\s*(?:\)|\[\s*\]|undefined)/u,
  /new Intl\.(?:NumberFormat|DateTimeFormat|RelativeTimeFormat|ListFormat)\(\s*(?:\)|\[\s*\]|undefined)/u,
  /\b(?:formatDateTimeSafe|formatOptionalIsoDate|formatTimestamp|formatShortDateTime|formatDate)\(/u,
];
/** Where those older helpers are defined; callers are what is checked. */
const DEFINITIONS = new Set(['utilities/date.utility.ts', 'utilities/format.utility.ts']);

function filesUnder(dir: string): string[] {
  return readdirSync(path.join(SRC, dir)).flatMap((name) => {
    const child = `${dir}/${name}`;
    if (statSync(path.join(SRC, child)).isDirectory()) {
      return name === '__tests__' ? [] : filesUnder(child);
    }
    return /\.tsx?$/u.test(name) ? [child] : [];
  });
}

function resolveImport(from: string, specifier: string): string | null {
  const base = specifier.startsWith('@/')
    ? specifier.slice(2)
    : path.posix.join(path.posix.dirname(from), specifier);
  const found = ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
    .map((suffix) => `${base}${suffix}`)
    .find((file) => existsSync(path.join(SRC, file)) && statSync(path.join(SRC, file)).isFile());
  return found ?? null;
}

/** name -> file, for the utilities barrel, so a barrel import is followed to its own file only. */
function barrelExports(): Map<string, string> {
  const barrel = readFileSync(path.join(SRC, 'utilities/index.ts'), 'utf8');
  const map = new Map<string, string>();
  for (const [, names = '', from = ''] of barrel.matchAll(/export \{([^}]*)\} from '([^']+)'/gu)) {
    const file = resolveImport('utilities/index.ts', from);
    for (const name of names.split(',').map((part) => part.trim())) {
      if (name && file) {
        map.set(name, file);
      }
    }
  }
  return map;
}

function reachedFiles(): string[] {
  const barrel = barrelExports();
  const seen = new Set<string>();
  const todo = PAGES.flatMap(filesUnder);
  for (let file = todo.pop(); file !== undefined; file = todo.pop()) {
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    const text = readFileSync(path.join(SRC, file), 'utf8');
    const imports = text.matchAll(
      /(?:import|export)\s+(?!type\b)([\s\S]*?)\sfrom\s+'((?:@\/|\.)[^']+)'/gu,
    );
    for (const [, names = '', specifier = ''] of imports) {
      if (specifier === '@/utilities') {
        for (const name of names.replaceAll(/[{}]/gu, '').split(',')) {
          const target = barrel.get(name.trim());
          if (target) {
            todo.push(target);
          }
        }
        continue;
      }
      const target = resolveImport(file, specifier);
      if (
        target &&
        !/^(?:types|enums|lib\/i18n|constants\/index|components\/index|hooks\/index)/u.test(target)
      ) {
        todo.push(target);
      }
    }
  }
  return [...seen];
}

function parse(file: string): ts.SourceFile {
  const text = readFileSync(path.join(SRC, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** `file#name` -> the position of its optional `locale` argument. */
function optionalLocaleArguments(files: string[]): Map<string, number> {
  const found = new Map<string, number>();
  for (const file of files) {
    for (const statement of parse(file).statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name) {
        const index = statement.parameters.findIndex(
          (p) => p.name.getText() === 'locale' && (p.questionToken ?? p.initializer) !== undefined,
        );
        if (index >= 0) {
          found.set(`${file}#${statement.name.text}`, index);
        }
      }
    }
  }
  return found;
}

/** Calls in `file` that leave an optional `locale` out, so the browser's language is used. */
function callsWithoutLocale(
  file: string,
  optional: Map<string, number>,
  barrel: Map<string, string>,
): string[] {
  const source = parse(file);
  const from = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) {
      continue;
    }
    const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const { name } of bindings.elements) {
        const target =
          specifier === '@/utilities' ? barrel.get(name.text) : resolveImport(file, specifier);
        if (target) {
          from.set(name.text, target);
        }
      }
    }
  }
  const offenders: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      const index = optional.get(`${from.get(name) ?? file}#${name}`);
      if (index !== undefined && node.arguments.length <= index) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        offenders.push(`${file}:${line + 1}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return offenders;
}

describe('billing, pricing, plan and usage pages format in the app language', () => {
  const files = reachedFiles();

  it('walks the pages and what they import', () => {
    expect(files).toContain('components/billing/billing-status-banner.tsx');
    expect(files).toContain('components/common/client-split-table.tsx');
    expect(files).toContain('utilities/plan-display.utility.ts');
  });

  it('formats nothing without the app language', () => {
    const offenders = files
      .filter((file) => !DEFINITIONS.has(file))
      .flatMap((file) =>
        readFileSync(path.join(SRC, file), 'utf8')
          .split('\n')
          .flatMap((line, index) =>
            UNLOCALISED.some((pattern) => pattern.test(line)) ? [`${file}:${index + 1}`] : [],
          ),
      );
    expect(offenders).toEqual([]);
  });

  // The invoice totals left an optional `locale` out and nothing noticed.
  // Reads every frontend source file; CI shards need more than the default 5 s.
  it('passes the app language wherever a helper takes it as optional', () => {
    const optional = optionalLocaleArguments(files);
    expect(optional.size).toBeGreaterThan(0);
    const barrel = barrelExports();
    expect(files.flatMap((file) => callsWithoutLocale(file, optional, barrel))).toEqual([]);
  }, 30_000);
});
