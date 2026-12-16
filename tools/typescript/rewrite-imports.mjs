// Rewrites the import paths in a compiled `dist/` so Node's ESM loader can run it:
//   1. `paths` aliases (`@app/x`) become relative paths with the file extension, and
//   2. relative imports get their `.js` or `/index.js` (what `tsc-alias -f` does).
//
// This is `tsc-alias -p <tsconfig> -f` in one process with no start-up cost, and it
// writes the same bytes. It follows tsc-alias's algorithm step by step (its source is
// MIT licensed; the import regular expressions and the path helpers below are ports)
// for the configuration this repository uses: `moduleResolution: bundler`, `rootDir`
// a sub-directory, `paths` of the form `"@x/*": ["./src/x/*"]`, no `baseUrl`, no
// project references. Any other configuration throws `UnsupportedConfig` and the
// caller runs the real tsc-alias, so a new kind of tsconfig can never silently build
// a different dist.
//
// Every change is computed in memory first; nothing is written when a file turns out to
// be unsupported part-way, so the fallback always starts from the compiler's output.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';

export class UnsupportedConfig extends Error {}

const requireFromHere = createRequire(import.meta.url);

/** Files whose imports are rewritten: `{mjs,cjs,js,jsx,d.{mts,cts,ts,tsx}}`. */
const SCANNED_SUFFIXES = ['.mjs', '.cjs', '.js', '.jsx', '.d.mts', '.d.cts', '.d.ts', '.d.tsx'];
/** tsc-alias `DEFAULT_FILE_EXTENSIONS`: what counts as an existing import target. */
const FILE_EXTENSIONS = ['js', 'json', 'jsx', 'cjs', 'mjs', 'd.ts', 'd.tsx', 'd.cts', 'd.mts'];
/** tsc-alias runtime extensions with `.js` first: an import that already ends in one is complete. */
const RUNTIME_EXTENSIONS = ['.js', '.json', '.jsx', '.cjs', '.mjs'];
/** Every import form the regular expression below can match starts with one of these words. */
const IMPORT_WORDS = ['import', 'require', 'from', 'module'];

// ---------------------------------------------------------------- import regular expressions
const ANY_QUOTE = `["']`;
const PATH_STRING_CONTENT = `[^"'\r\n]+`;
const IMPORT_STRING = `(?:${ANY_QUOTE}${PATH_STRING_CONTENT}${ANY_QUOTE})`;
const IMPORT_REGEX_SOURCE = `(?:${[
  `(?:\\b(?:import|require)\\s*\\(\\s*(\\/\\*.*\\*\\/\\s*)?${IMPORT_STRING}(?:\\s*,[\\s\\S]*?)?\\s*\\))`,
  `(?:\\bimport\\s+${IMPORT_STRING})`,
  `(?:\\bimport${IMPORT_STRING})`,
  `(?:\\bfrom\\s+${IMPORT_STRING})`,
  `(?:\\bfrom${IMPORT_STRING})`,
  `(?:\\bmodule\\s+${IMPORT_STRING})`,
].join('|')})`;
const IMPORT_REGEX = new RegExp(IMPORT_REGEX_SOURCE, 'g');
const STRING_REGEX = new RegExp(
  `(?<pathWithQuotes>${ANY_QUOTE}(?<path>${PATH_STRING_CONTENT})${ANY_QUOTE})`,
);

// ---------------------------------------------------------------- small path helpers
/** `normalize-path`: forward slashes, no duplicate or trailing slash. */
function normalizePath(path) {
  if (path === '\\' || path === '/') return '/';
  if (path.length <= 1) return path;
  // Nothing to normalize: no backslash, no doubled slash, no trailing slash. The common case.
  if (!path.includes('\\') && !path.includes('//') && !path.endsWith('/')) return path;
  let prefix = '';
  if (path.length > 4 && path[3] === '\\') {
    const ch = path[2];
    if ((ch === '?' || ch === '.') && path.slice(0, 2) === '\\\\') {
      path = path.slice(2);
      prefix = '//';
    }
  }
  const segments = path.split(/[/\\]+/);
  if (segments[segments.length - 1] === '') segments.pop();
  return prefix + segments.join('/');
}

const isDeclarationPath = (path) => /\.d(\..*)?\.[mc]?ts(x)?$/.test(path);
const removeJavascriptExtension = (path) =>
  isDeclarationPath(path) ? path : path.replace(/\.([mc])?[j]s(x)?$/, '');
const declarationToJsExtension = (path) => path.replace(/\.d\.([mc])?ts(x)?$/, '.$1js$2');

/** A file-system view that remembers answers: dist does not change while it is rewritten. */
class DiskView {
  #exists = new Map();
  #directories = new Map();

  exists(path) {
    let answer = this.#exists.get(path);
    if (answer === undefined) {
      answer = existsSync(path);
      this.#exists.set(path, answer);
    }
    return answer;
  }

  isDirectory(path) {
    let answer = this.#directories.get(path);
    if (answer === undefined) {
      answer = statSync(path).isDirectory();
      this.#directories.set(path, answer);
    }
    return answer;
  }

  /** tsc-alias `getImportablePath`: the real file an import path stands for, or null. */
  importablePath(path) {
    const valid = this.exists(path);
    if (extname(path) && valid) return path;
    const withoutJs = removeJavascriptExtension(path);
    for (const ext of FILE_EXTENSIONS) {
      const candidate = `${withoutJs}.${ext}`;
      if (this.exists(candidate)) return candidate;
    }
    if (!valid) return null;
    if (this.isDirectory(path)) {
      for (const ext of FILE_EXTENSIONS) {
        const index = join(path, `index.${ext}`);
        if (this.exists(index)) return index;
      }
      return null;
    }
    return path;
  }

  /** tsc-alias `PathCache.exists`: the path, or the path plus an output extension, exists. */
  existsWithExtension(path) {
    if (this.exists(path)) return true;
    const withoutJs = removeJavascriptExtension(path);
    return FILE_EXTENSIONS.some(
      (ext) => this.exists(`${path}.${ext}`) || this.exists(`${withoutJs}.${ext}`),
    );
  }
}

/** tsc-alias `PathCache.getAAP`: where an alias target really is inside dist, or `---` + a guess. */
function absoluteAliasPath(disk, basePath, aliasPath) {
  const parents = aliasPath.match(/^((?:\.\.(?:\/|\\))+)(.*)/);
  const parentSteps = parents ? parents[1] : '';
  const remaining = parents ? parents[2] : aliasPath;
  const root = join(basePath, parentSteps);
  const parts = remaining.split('/').filter((part) => !part.match(/^\.$|^\s*$/));
  let part = parts.shift() || '';
  let found = false;
  while (!(found = disk.existsWithExtension(join(root, part))) && parts.length) {
    part = parts.shift();
  }
  if (found) {
    const importable = disk.importablePath(join(root, part, parts.join('/')));
    if (importable) return importable;
  }
  return `---${join(root, parts.join('/'))}`;
}

// ---------------------------------------------------------------- tsconfig
/** Removes comments and trailing commas so a tsconfig can be read with JSON.parse. */
function parseJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
      out += '\n';
    } else if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2);
      if (i === -1) throw new UnsupportedConfig('unterminated comment in tsconfig');
      i += 1;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/** The compiler options of a tsconfig and its same-folder `extends` chain. */
function loadCompilerOptions(file, seen = new Set()) {
  if (seen.has(file)) throw new UnsupportedConfig('tsconfig extends loop');
  seen.add(file);
  const raw = parseJsonc(readFileSync(file, 'utf8'));
  if (raw.references || raw['tsc-alias']) {
    throw new UnsupportedConfig('project references or a tsc-alias section');
  }
  let inherited = {};
  if (raw.extends !== undefined) {
    const parent = raw.extends;
    if (typeof parent !== 'string' || !parent.startsWith('./') || parent.includes('..')) {
      throw new UnsupportedConfig(
        `extends ${JSON.stringify(parent)} is not a file in the same folder`,
      );
    }
    inherited = loadCompilerOptions(
      join(dirname(file), parent.endsWith('.json') ? parent : `${parent}.json`),
      seen,
    );
  }
  return { ...inherited, ...raw.compilerOptions };
}

/** Everything the rewrite needs, derived the way tsc-alias derives it; throws when unsure. */
function buildContext(configFile) {
  const options = loadCompilerOptions(configFile);
  const configDir = dirname(configFile);
  if (String(options.moduleResolution ?? '').toLowerCase() !== 'bundler') {
    throw new UnsupportedConfig('moduleResolution is not bundler');
  }
  if (options.baseUrl || options.declarationDir)
    throw new UnsupportedConfig('baseUrl or declarationDir is set');
  if (typeof options.outDir !== 'string') throw new UnsupportedConfig('outDir is not set');
  const outDir = isAbsolute(options.outDir) ? options.outDir : join(configDir, options.outDir);
  const rootDir = options.rootDir ?? '.';
  const rawPaths = options.paths ?? {};
  const aliasKeys = Object.keys(rawPaths);
  const context = { configDir, outDir, baseUrl: '', aliases: [], disk: new DiskView() };
  if (aliasKeys.length === 0) return context;

  // tsc-alias makes `rootDir` the `baseUrl` when there are paths and no baseUrl.
  const normalizedBase = normalize(rootDir);
  if (
    !normalizedBase ||
    normalizedBase === '.' ||
    normalizedBase.startsWith('..') ||
    isAbsolute(rootDir)
  ) {
    throw new UnsupportedConfig('rootDir is the project root, a parent or absolute');
  }
  context.baseUrl = rootDir;
  const rootAbsolute = resolve(configDir, rootDir);
  const cleanBase = rootDir.replace(/^(\.\/|\/)/, '');
  const strippedBase = cleanBase.replace(/^src\//, '');
  const prefixes = [];
  for (const key of aliasKeys) {
    const targets = rawPaths[key];
    const keyOk = /^[^*]+\/\*$/.test(key);
    const targetOk =
      Array.isArray(targets) &&
      targets.length === 1 &&
      /^\.\/[^*]+\/\*$/.test(targets[0]) &&
      !targets[0].includes('..');
    if (!keyOk || !targetOk)
      throw new UnsupportedConfig(`paths entry ${key} is not of the form "@x/*": ["./dir/*"]`);
    const target = relative(rootAbsolute, resolve(configDir, targets[0])); // `app/*`
    if (target.startsWith('..') || isAbsolute(target) || /^(\.\/|)node_modules/.test(target)) {
      throw new UnsupportedConfig(`paths entry ${key} points outside rootDir or into node_modules`);
    }
    const prefix = key.slice(0, -1); // `@app/`
    const path = target.replace(/\*$/, ''); // `app/`
    // tsc-alias looks for the target under dist/<rootDir>/ first; with rootDir ./src that is
    // dist/src/, which only exists when the compiler kept the folder. Then we are not sure.
    for (const candidate of [join(outDir, cleanBase), join(outDir, strippedBase)]) {
      if (context.disk.existsWithExtension(normalizePath(normalize(`${candidate}/${path}`)))) {
        throw new UnsupportedConfig(`dist keeps the ${cleanBase} folder`);
      }
    }
    prefixes.push(prefix);
    context.aliases.push({ prefix, path, basePath: outDir });
  }
  // The alias trie of tsc-alias is a longest-prefix match only while no prefix contains another.
  for (const a of prefixes) {
    for (const b of prefixes) {
      if (a !== b && (a.startsWith(b) || b.startsWith(a)))
        throw new UnsupportedConfig('alias prefixes overlap');
    }
  }
  return context;
}

// ---------------------------------------------------------------- the three replacers
/** The module name inside an import statement: the first quoted string of it. */
function moduleOf(statement) {
  return statement.match(STRING_REGEX)?.groups?.path;
}

/** `@app/x` -> `../app/x.js` (tsc-alias default replacer). */
function replaceAlias(statement, file, context) {
  const requiredModule = moduleOf(statement);
  if (typeof requiredModule !== 'string')
    throw new UnsupportedConfig(`unexpected import statement ${statement}`);
  if (requiredModule.startsWith('.')) return statement;
  const alias = context.aliases.find((entry) => requiredModule.startsWith(entry.prefix));
  if (!alias) return statement;

  const starValue = requiredModule.slice(alias.prefix.length);
  const concrete = starValue ? `${alias.path}${alias.path ? '/' : ''}${starValue}` : alias.path;
  const absolute = absoluteAliasPath(context.disk, alias.basePath, concrete);
  let resolved = null;
  if (!absolute.startsWith('---')) {
    const candidate = normalizePath(absolute);
    if (context.disk.existsWithExtension(candidate)) resolved = candidate;
  }
  if (resolved === null) {
    resolved = existingArtifact(context, concrete);
    if (resolved === null) return statement;
  }
  const target = declarationToJsExtension(resolved);

  let relativePath = normalizePath(relative(dirname(file), target));
  if (!relativePath.startsWith('.')) relativePath = `./${relativePath}`;
  return rewriteStatement(statement, alias, relativePath, requiredModule);
}

/** tsc-alias `normalizePathExtension`: a TypeScript extension becomes its JavaScript one. */
function normalizePathExtension(path) {
  const dot = path.lastIndexOf('.');
  const before = path.slice(0, dot);
  const after = path.slice(dot);
  if (after.includes('/') || after.includes('\\')) return path;
  if (isDeclarationPath(after)) return `${before}${after}`;
  return `${before}${after.replace(/\.([mc])?ts(x)?$/, '.$1js$2')}`;
}

/** tsc-alias `resolveExistingArtifact`: an alias target that is in the source tree, not in dist. */
function existingArtifact(context, concrete) {
  const sourcePath = resolve(context.configDir, context.baseUrl, concrete);
  const importable = context.disk.importablePath(sourcePath);
  if (!importable || !FILE_EXTENSIONS.some((extension) => importable.endsWith(`.${extension}`)))
    return null;
  const runtime = normalizePathExtension(declarationToJsExtension(importable));
  return statSafe(runtime) ? normalizePath(runtime) : null;
}

function statSafe(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** tsc-alias `rewriteImportStatement`. */
function rewriteStatement(statement, alias, relativePath, requiredModule) {
  const specifier = statement.match(/(["'])(?<path>[^"'\r\n]+)\1/);
  if (specifier && specifier.groups.path === requiredModule) {
    const quote = specifier[1];
    return statement.replace(
      `${quote}${requiredModule}${quote}`,
      `${quote}${normalizePath(relativePath)}${quote}`,
    );
  }
  let index = statement.indexOf(alias.prefix);
  const rewritten = `${statement.substring(0, index)}${relativePath}/${statement.substring(index + alias.prefix.length)}`;
  const modulePath = rewritten.match(STRING_REGEX)?.groups?.path;
  if (!modulePath) return rewritten;
  return rewritten.replace(modulePath, normalizePath(modulePath));
}

/** tsc-alias `base-url` replacer: a bare import that is really a folder of dist. */
function replaceBaseUrl(statement, file, context) {
  const requiredModule = moduleOf(statement);
  if (typeof requiredModule !== 'string')
    throw new UnsupportedConfig(`unexpected import statement ${statement}`);
  if (requiredModule.startsWith('.')) return statement;
  // tsc-alias asks Node to resolve the module first and only then looks inside dist. Looking
  // inside dist is a few file-system checks; resolving is not, and when dist has no such
  // folder (always, for a real package) the answer is the same either way.
  const candidates = [join(context.outDir, context.baseUrl), context.outDir];
  const basePath = candidates.find((candidate) =>
    context.disk.importablePath(join(candidate, requiredModule)),
  );
  if (!basePath) return statement;
  try {
    requireFromHere.resolve(requiredModule, { paths: [dirname(file)] });
    return statement;
  } catch {
    // Not a package: tsc-alias turns it into a relative path into dist.
  }
  let relativePath = normalizePath(relative(dirname(file), basePath));
  if (!relativePath.startsWith('.')) relativePath = `./${relativePath}`;
  const index = statement.indexOf(requiredModule);
  const rewritten = `${statement.substring(0, index)}${relativePath}/${statement.substring(index)}`;
  const modulePath = rewritten.match(STRING_REGEX)?.groups?.path;
  if (!modulePath) return rewritten;
  return rewritten.replace(modulePath, normalizePath(modulePath));
}

/** tsc-alias `resolveFullPath`: the import path with the `.js` or `/index.js` it needs. */
function fullImportPath(path, file, context) {
  if (RUNTIME_EXTENSIONS.some((extension) => path.endsWith(extension))) return path;
  if (!path.startsWith('.')) return path; // moduleResolution bundler: packages are left alone
  const absolute = resolve(dirname(file), path);
  const ext = RUNTIME_EXTENSIONS.find((candidate) =>
    context.disk.exists(`${absolute}${candidate}`),
  );
  if (ext) return `${path}${ext}`;
  const indexExt = RUNTIME_EXTENSIONS.find((candidate) =>
    context.disk.exists(join(absolute, `index${candidate}`)),
  );
  if (!indexExt) return path;
  const indexPath = join(path, `index${indexExt}`);
  const needsDot = (path === '.' || path.startsWith('./')) && !indexPath.startsWith('./');
  return needsDot ? `./${indexPath}` : indexPath;
}

/** tsc-alias `-f` pass over one import statement (it normalizes the path even when nothing is added). */
function completePath(statement, file, context) {
  const match = statement.match(STRING_REGEX);
  if (!match) return statement;
  const { path, pathWithQuotes } = match.groups;
  const full = normalizePath(fullImportPath(path, file, context));
  // Same text back. The $ test keeps the replacement-pattern rules of String.replace exact.
  if (full === path && !path.includes('$')) return statement;
  return statement.replace(pathWithQuotes, pathWithQuotes.replace(path, full));
}

/** The rewritten source of one file. Order as in tsc-alias: alias, base-url, full path. */
function rewriteSource(code, file, context) {
  if (!IMPORT_WORDS.some((word) => code.includes(word))) return code;
  return code.replace(IMPORT_REGEX, (statement) => {
    let result = replaceAlias(statement, file, context);
    if (context.baseUrl) result = replaceBaseUrl(result, file, context);
    return completePath(result, file, context);
  });
}

// ---------------------------------------------------------------- files
/** Every scanned file under `dir`, skipping `node_modules`, like tsc-alias's glob. */
function listScannedFiles(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      const stats = statSync(path, { throwIfNoEntry: false });
      isDirectory = stats?.isDirectory() ?? false;
      isFile = stats?.isFile() ?? false;
    }
    if (isDirectory) {
      if (entry.name !== 'node_modules') listScannedFiles(path, found);
    } else if (isFile && SCANNED_SUFFIXES.some((suffix) => entry.name.endsWith(suffix))) {
      found.push(path);
    }
  }
  return found;
}

/**
 * Rewrites every import in the compiled output of `configFile`'s project.
 * Returns the number of files changed. Throws `UnsupportedConfig` before writing anything
 * when it cannot guarantee the result is what tsc-alias would write.
 */
export function rewriteImports(configFile) {
  const context = buildContext(configFile);
  if (!existsSync(context.outDir)) return 0;
  const changes = [];
  for (const file of listScannedFiles(context.outDir)) {
    const code = readFileSync(file, 'utf8');
    const rewritten = rewriteSource(code, file, context);
    if (rewritten !== code) changes.push([file, rewritten]);
  }
  for (const [file, rewritten] of changes) writeFileSync(file, rewritten, 'utf8');
  return changes.length;
}
