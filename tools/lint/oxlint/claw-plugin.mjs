// Oxlint JS plugin `claw`: the real upstream ESLint rules that Oxlint has no native version of,
// plus ClawAI's own architecture rules. Nothing here is re-implemented: every rule loads the
// upstream file and hands Oxlint its `create`, so findings match ESLint's.
//
// Rule names are stable (other lint configs refer to them):
//   claw/no-restricted-syntax       ESLint core
//   claw/no-unsafe-optional-chaining ESLint core
//   claw/no-for-each                eslint-plugin-unicorn  (unicorn/no-for-each)
//   claw/no-array-push-push         eslint-plugin-unicorn  (deprecated upstream: a no-op, kept for parity)
//   claw/prefer-single-call         eslint-plugin-unicorn  (the rule that replaced no-array-push-push)
//   claw/<other unicorn rule>       eslint-plugin-unicorn  (see UNICORN_RULES)
//   claw/no-useless-path-segments   eslint-plugin-import-x
//   claw/no-duplicates              eslint-plugin-import-x
//   claw/no-unused-private-class-members ESLint core
//   claw/import-order               eslint-plugin-import-x (import-x/order)
//   claw/consistent-type-imports    typescript-eslint, with the tsconfig decorator flags it reads from the parser
//   claw/architecture-*             eslint/architecture-plugin (4 rules)
//
// Every rule also honours `// eslint-disable...` comments that name its old ESLint rule (see withEslintName),
// so the disable comments already in the code keep working.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

// Packages hide their rule files behind `exports`; an absolute path to the file is not subject to it.
const packageDir = (name) => {
  for (const dir of require.resolve.paths(name)) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
  }
  throw new Error(`claw-plugin: cannot find package ${name}`);
};

const memo = new Map();
const once = (key, load) => {
  if (!memo.has(key)) memo.set(key, load());
  return memo.get(key);
};

const loadEslintCore = (name) =>
  once(`eslint:${name}`, () =>
    require(path.join(packageDir('eslint'), 'lib', 'rules', `${name}.js`)),
  );
const loadImportX = (name) =>
  once(`import-x:${name}`, () => {
    const mod = require(
      path.join(packageDir('eslint-plugin-import-x'), 'lib', 'rules', `${name}.js`),
    );
    return mod.default ?? mod;
  });
const loadUnicorn = (name) =>
  once(`unicorn:${name}`, () => {
    // unicorn builds its rule table from one index; only the named rule's body is loaded lazily by it.
    const plugin = require(path.join(packageDir('eslint-plugin-unicorn'), 'dist', 'index.js'));
    return (plugin.default ?? plugin).rules[name];
  });
const loadArchitecture = (name) =>
  once(`arch:${name}`, () => {
    const mod = require(
      path.resolve(import.meta.dirname, '../../../eslint/architecture-plugin/rules', `${name}.mjs`),
    );
    return mod.default ?? mod;
  });

// ── typescript-eslint rules that read tsconfig flags through the parser ──────────────────────────
// consistent-type-imports does nothing in a file that has a decorator when the tsconfig sets both
// experimentalDecorators and emitDecoratorMetadata (an import used only as a constructor parameter type
// is a runtime value there). Oxlint has no parser services, so the flags are read from the nearest
// tsconfig.json and handed to the real rule.
const tsconfigFlags = new Map();
// tsconfig.json is JSON with comments and trailing commas; strip them without touching strings.
const readJsonc = (file) => {
  const text = fs.readFileSync(file, 'utf8');
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
};
const compilerFlagsOf = (file, depth = 0) => {
  const json = readJsonc(file);
  const own = json.compilerOptions ?? {};
  if (typeof json.extends !== 'string' || !json.extends.startsWith('.') || depth > 5) return own;
  const parent = path.resolve(
    path.dirname(file),
    json.extends.endsWith('.json') ? json.extends : `${json.extends}.json`,
  );
  return fs.existsSync(parent) ? { ...compilerFlagsOf(parent, depth + 1), ...own } : own;
};
const decoratorFlagsFor = (filename) => {
  let dir = path.dirname(filename);
  const visited = [];
  for (;;) {
    if (tsconfigFlags.has(dir)) break;
    visited.push(dir);
    if (fs.existsSync(path.join(dir, 'tsconfig.json'))) {
      const o = compilerFlagsOf(path.join(dir, 'tsconfig.json'));
      tsconfigFlags.set(dir, {
        experimentalDecorators: o.experimentalDecorators === true,
        emitDecoratorMetadata: o.emitDecoratorMetadata === true,
      });
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      tsconfigFlags.set(dir, { experimentalDecorators: false, emitDecoratorMetadata: false });
      break;
    }
    dir = parent;
  }
  const flags = tsconfigFlags.get(dir);
  for (const v of visited) tsconfigFlags.set(v, flags);
  return flags;
};
// Looks for a decorator on top-level classes, their members and their constructor/method parameters.
const decorated = (n) => Array.isArray(n?.decorators) && n.decorators.length > 0;
const hasDecorator = (program) => {
  for (const statement of program.body) {
    const node = statement.declaration ?? statement;
    if (node.type !== 'ClassDeclaration' && node.type !== 'ClassExpression') continue;
    if (decorated(node)) return true;
    for (const member of node.body.body) {
      if (decorated(member)) return true;
      if (member.value?.params?.some((param) => decorated(param) || decorated(param.parameter)))
        return true;
    }
  }
  return false;
};
// A view of `real` with some properties replaced. It wraps an empty object: the real ones have frozen
// properties a proxy may not lie about.
const forward = (real, overrides) =>
  new Proxy(Object.create(null), {
    get: (_, prop) => {
      if (prop in overrides) return overrides[prop];
      const value = Reflect.get(real, prop, real);
      return typeof value === 'function' ? value.bind(real) : value;
    },
    has: (_, prop) => prop in overrides || prop in real,
  });
const withParserServices = (load, makeServices) => ({
  get meta() {
    return load().meta;
  },
  create(context) {
    const sourceCode = forward(context.sourceCode, { parserServices: makeServices(context) });
    return load().create(forward(context, { sourceCode }));
  },
});
// ESLint ran with type information, and some unicorn rules change what they report when a program
// exists (prefer-ternary skips an untyped `let x = a; if (c) x = b;`). Without a type checker here, a
// program whose every type question throws gives the same answer: those rules catch the error and fall
// back to what they do with a program but no type.
const noTypeServices = () => {
  const unavailable = () => {
    throw new Error('no type information');
  };
  return { program: { getTypeChecker: unavailable }, getTypeAtLocation: unavailable };
};
const withDecoratorFlags = (load) => ({
  get meta() {
    return load().meta;
  },
  create(context) {
    const flags = decoratorFlagsFor(context.filename ?? context.getFilename());
    // With both flags on, the real rule does nothing in a file that has a decorator, so a file where a
    // decorator is found cheaply needs no analysis at all. A file where none is found is analysed
    // as before, so this never changes what is reported.
    if (
      flags.experimentalDecorators &&
      flags.emitDecoratorMetadata &&
      hasDecorator(context.sourceCode.ast)
    )
      return {};
    const parserServices = {
      esTreeNodeToTSNodeMap: new Map(),
      tsNodeToESTreeNodeMap: new Map(),
      program: null,
      ...flags,
    };
    const sourceCode = forward(context.sourceCode, { parserServices });
    const patched = forward(context, { sourceCode });
    return load().create(patched);
  },
});
const loadTsEslint = (name) =>
  once(`ts-eslint:${name}`, () => {
    const mod = require(
      path.join(packageDir('@typescript-eslint/eslint-plugin'), 'dist', 'rules', `${name}.js`),
    );
    return mod.default ?? mod;
  });

// ── import-x/no-useless-path-segments ──────────────────────────────────────────────────────────────
// The real rule resolves every relative import on disk before it can decide. It can only report an import
// whose normalised form differs from what is written, or one that starts with '../' and then re-enters one of
// the file's own ancestor directories (`../x/y` from inside `.../x/z/` is `../y`). Every other import is
// skipped here without touching the disk; the rest go to the real rule unchanged.
const importSourceOf = (node) => {
  if (typeof node.source?.value === 'string') return node.source.value;
  return null;
};
const cannotBeUseless = (importPath, fileDir) => {
  if (!importPath.startsWith('.')) return true; // the real rule returns early for these anyway
  if (path.posix.normalize(importPath) !== importPath) return false;
  if (importPath.startsWith('./')) return true;
  const match = /^((?:\.\.\/)+)([^/.][^/]*)(\/|$)/.exec(importPath);
  if (match === null) return false;
  const up = match[1].length / 3; // number of leading '../'
  let ancestor = fileDir;
  for (let i = 1; i < up; i++) ancestor = path.dirname(ancestor);
  return path.basename(ancestor) !== match[2];
};
const withImportPrefilter = (load) => ({
  get meta() {
    return load().meta;
  },
  create(context) {
    const visitor = load().create(context);
    const fileDir = path.dirname(context.physicalFilename ?? context.filename);
    return Object.fromEntries(
      Object.entries(visitor).map(([key, handler]) => [
        key,
        (node) => {
          const source = importSourceOf(node);
          if (source !== null && cannotBeUseless(source, fileDir)) return;
          handler(node);
        },
      ]),
    );
  },
});

// ── import-x/no-duplicates ──────────────────────────────────────────────────────────────────────────
// Reports two imports that resolve to the same module. Oxlint's own version also treats `x.ts?raw` as `x`;
// import-x does not, so the real rule is used. It resolves every import on disk, so a file whose imports
// cannot collide (no two share a module once extension, `./`, `/index` and `?query` are ignored) skips it.
const moduleKey = (source) =>
  path.posix
    .normalize(source.split('?')[0])
    .replace(/\.(?:[cm]?[jt]sx?|json|node)$/, '')
    .replace(/\/index$/, '');
const withDuplicateImportPrefilter = (load) => ({
  get meta() {
    return load().meta;
  },
  create(context) {
    const seen = new Set();
    let mayCollide = false;
    for (const statement of context.sourceCode.ast.body) {
      if (statement.type !== 'ImportDeclaration') continue;
      const key = moduleKey(String(statement.source.value));
      if (seen.has(key)) {
        mayCollide = true;
        break;
      }
      seen.add(key);
    }
    return mayCollide ? load().create(context) : {};
  },
});

// The real rule's `meta` (schema, messages, fixable) is needed by Oxlint before `create` runs, so it
// is read lazily through getters: a rule that no config enables is never loaded.
const lazyRule = (load) => ({
  get meta() {
    return load().meta;
  },
  create: (context) => load().create(context),
});

// Real eslint-plugin-unicorn rules. Oxlint has native versions of most of them, but a native rule can
// differ from unicorn 80 (it reports more, or less); the config uses the real one wherever the two
// disagreed on this codebase. `no-for-each` and `no-array-push-push` have no native version at all.
const UNICORN_RULES = [
  'no-for-each',
  'no-array-push-push',
  'prefer-single-call',
  'prefer-ternary',
  'no-useless-undefined',
  'no-nested-ternary',
  'no-lonely-if',
  'prefer-array-find',
  'prefer-array-some',
  'prefer-at',
  'prefer-includes',
  'prefer-number-properties',
  'prefer-spread',
  'prefer-string-replace-all',
  'prefer-string-slice',
  'prefer-node-protocol',
];

// ESLint core rules whose Oxlint version disagrees with ESLint on this codebase.
// no-unsafe-optional-chaining: Oxlint also reports `const { a } = b?.c as T`; ESLint does not.
// no-unused-private-class-members: Oxlint also reports TypeScript `private` members; ESLint only checks `#private`.
const CORE_RULES = [
  'no-restricted-syntax',
  'no-unsafe-optional-chaining',
  'no-unused-private-class-members',
];

// Existing `// eslint-disable-next-line unicorn/prefer-ternary` style comments name the ESLint rule, but
// these rules run as `claw/<name>`, which Oxlint does not match to that comment. This wrapper keeps the
// comments working: a report on a line disabled under the ESLint name is dropped. It reads the comments
// only in a file that mentions `eslint-disable`, so most files pay nothing.
const disabledLines = (sourceCode, eslintId) => {
  const ranges = [];
  let blockStart = null;
  for (const comment of sourceCode.getAllComments()) {
    const match = /^\s*eslint-(disable-next-line|disable-line|disable|enable)\b([^]*)$/.exec(
      comment.value,
    );
    if (!match) continue;
    const ids = match[2]
      .split(/\s--\s/)[0]
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    if (!ids.includes(eslintId)) continue;
    const { start, end } = comment.loc;
    if (match[1] === 'disable-next-line') ranges.push([end.line + 1, end.line + 1]);
    else if (match[1] === 'disable-line') ranges.push([start.line, start.line]);
    else if (match[1] === 'disable') blockStart ??= start.line;
    else if (blockStart !== null) {
      ranges.push([blockStart, start.line]);
      blockStart = null;
    }
  }
  if (blockStart !== null) ranges.push([blockStart, Infinity]);
  return ranges;
};
const reportLine = (descriptor) =>
  (descriptor.loc?.start ?? descriptor.loc ?? descriptor.node?.loc?.start)?.line;
const withEslintName = (eslintId, rule) => ({
  get meta() {
    return rule.meta;
  },
  create(context) {
    const { sourceCode } = context;
    if (!sourceCode.text.includes('eslint-disable')) return rule.create(context);
    const ranges = disabledLines(sourceCode, eslintId);
    if (ranges.length === 0) return rule.create(context);
    const report = (descriptor) => {
      const line = reportLine(descriptor);
      if (ranges.some(([from, to]) => line >= from && line <= to)) return;
      context.report(descriptor);
    };
    // The proxy wraps an empty object: the real context has frozen properties a proxy may not lie about.
    const patched = new Proxy(Object.create(null), {
      get: (_, prop) => {
        if (prop === 'report') return report;
        const value = Reflect.get(context, prop, context);
        return typeof value === 'function' ? value.bind(context) : value;
      },
      has: (_, prop) => prop === 'report' || prop in context,
    });
    return rule.create(patched);
  },
});

// The ESLint name each rule had before, which is what the disable comments in the code say.
const ESLINT_NAMES = {
  'consistent-type-imports': '@typescript-eslint/consistent-type-imports',
  'no-duplicates': 'import-x/no-duplicates',
  'no-useless-path-segments': 'import-x/no-useless-path-segments',
  'import-order': 'import-x/order',
  ...Object.fromEntries(CORE_RULES.map((name) => [name, name])),
  ...Object.fromEntries(UNICORN_RULES.map((name) => [name, `unicorn/${name}`])),
};

const rules = {
  ...Object.fromEntries(CORE_RULES.map((name) => [name, lazyRule(() => loadEslintCore(name))])),
  ...Object.fromEntries(UNICORN_RULES.map((name) => [name, lazyRule(() => loadUnicorn(name))])),
  'prefer-ternary': withParserServices(() => loadUnicorn('prefer-ternary'), noTypeServices),
  'consistent-type-imports': withDecoratorFlags(() => loadTsEslint('consistent-type-imports')),
  'no-duplicates': withDuplicateImportPrefilter(() => loadImportX('no-duplicates')),
  'no-useless-path-segments': withImportPrefilter(() => loadImportX('no-useless-path-segments')),
  'import-order': lazyRule(() => loadImportX('order')),
  'architecture-no-cross-service-internal-imports': lazyRule(() =>
    loadArchitecture('no-cross-service-internal-imports'),
  ),
  'architecture-controller-no-logic': lazyRule(() => loadArchitecture('controller-no-logic')),
  'architecture-repository-no-throw': lazyRule(() => loadArchitecture('repository-no-throw')),
  'architecture-no-process-env-outside-config': lazyRule(() =>
    loadArchitecture('no-process-env-outside-config'),
  ),
};

export default {
  meta: { name: 'claw', version: '1.0.0' },
  rules: Object.fromEntries(
    Object.entries(rules).map(([name, rule]) => [
      name,
      ESLINT_NAMES[name] ? withEslintName(ESLINT_NAMES[name], rule) : rule,
    ]),
  ),
};
