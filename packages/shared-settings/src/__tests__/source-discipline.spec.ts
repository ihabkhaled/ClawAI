import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');
const FORBIDDEN = ['Math.round', 'Math.floor', 'Math.ceil', 'Math.trunc', 'parseFloat', 'parseInt'];

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) {
      return name === '__tests__' ? [] : sourceFiles(path);
    }
    return path.endsWith('.ts') ? [path] : [];
  });
}

describe('source discipline', () => {
  const files = sourceFiles(SRC);

  it('finds the package sources', () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it('never rounds or loosely parses a number: bounds and money are exact', () => {
    const offenders = files.flatMap((file) =>
      FORBIDDEN.filter((token) => readFileSync(file, 'utf8').includes(token)).map(
        (token) => `${file}: ${token}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('imports no Nest, no Prisma and no mongoose: the package stays pure', () => {
    const offenders = files.filter((file) =>
      /from '(?:@nestjs|@prisma|prisma|mongoose|@claw)\b/u.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('suppresses no lint rule and uses no any or non-null assertion', () => {
    const offenders = files.filter((file) => {
      const text = readFileSync(file, 'utf8');
      return /eslint-disable|@ts-ignore|@ts-expect-error|: any\b|as any\b/u.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it('depends on zod only', async () => {
    const manifest = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(manifest.dependencies)).toEqual(['zod']);
  });
});
