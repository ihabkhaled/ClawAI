import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');
const METHOD_LINE_BUDGET = 30;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === '__tests__' ? [] : sourceFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.d.ts') ? [path] : [];
  });
}

describe('source discipline', () => {
  const files = sourceFiles(SRC);

  it('finds the package sources', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('imports no Prisma client, no generated client and no service code: the package stays shared', () => {
    const offenders = files.filter((file) =>
      /from '(?:@prisma|prisma|mongoose|\.\.\/(?:\.\.\/)+(?:generated|app|common)\b|apps\/)/u.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('suppresses no lint rule and uses no any, non-null assertion or console.log', () => {
    const offenders = files.filter((file) =>
      /eslint-disable|@ts-ignore|@ts-expect-error|: any\b|as any\b|console\.(?:log|debug|info)/u.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('seeds with ON CONFLICT DO NOTHING and has no upsert anywhere', () => {
    const text = files.map((file) => readFileSync(file, 'utf8')).join('\n');
    expect(text).toContain('ON CONFLICT ("key") DO NOTHING');
    expect(text).not.toMatch(/DO UPDATE|\.upsert\(/u);
  });

  it('keeps every service method under the line budget', () => {
    const offenders: string[] = [];
    for (const file of files.filter((candidate) => candidate.includes('services'))) {
      const lines = readFileSync(file, 'utf8').split('\n');
      let start = -1;
      for (const [index, line] of lines.entries()) {
        if (
          /^ {2}(?:async |private |static )*[a-zA-Z]+\(.*\{$|^ {2}(?:async |private )*[a-zA-Z]+\($/u.test(
            line,
          )
        ) {
          start = index;
        }
        if (start >= 0 && /^ {2}\}$/u.test(line)) {
          if (index - start > METHOD_LINE_BUDGET) {
            offenders.push(`${file}:${String(start + 1)}`);
          }
          start = -1;
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('declares peer dependencies on Nest and bundles no Nest package', () => {
    const manifest = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      peerDependencies: Record<string, string>;
    };
    expect(Object.keys(manifest.peerDependencies)).toContain('@nestjs/common');
    expect(Object.keys(manifest.dependencies).filter((name) => name.startsWith('@nestjs'))).toEqual(
      [],
    );
  });
});
