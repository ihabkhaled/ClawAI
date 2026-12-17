// Oxlint JS plugin `frontend`: the upstream rules this workspace enables that Oxlint has no
// (or a different) native version of and that ../../tools/lint/oxlint/claw-plugin.mjs does not carry,
// plus faster versions of two import-x rules. Nothing is re-implemented: every rule loads the real
// upstream file and hands Oxlint its `create`. The only additions are cheap guards that return an
// empty visitor for a file the rule provably cannot report on, so findings are identical to upstream. The rule
// packages (and `eslint`, whose helpers they import) are root dev dependencies; ESLint itself never runs.
//
//   frontend/react-prop-types        eslint-plugin-react   react/prop-types (in the "recommended" preset)
//   frontend/react-no-deprecated     eslint-plugin-react   react/no-deprecated (same preset)
//   frontend/jsx-no-constructed-context-values   eslint-plugin-react; Oxlint's native rule also reports
//                                    calls and test callbacks, which upstream does not
//   frontend/role-has-required-aria-props        eslint-plugin-jsx-a11y; the native rule also checks
//                                    custom components, which upstream does not
//   frontend/filename-case           eslint-plugin-unicorn; the native rule never checks directory names
//   frontend/no-for-each             eslint-plugin-unicorn unicorn/no-for-each
//   frontend/no-return-await         ESLint core (deprecated but still enabled here)
//   frontend/import-order            eslint-plugin-import-x  import-x/order
//   frontend/no-useless-path-segments eslint-plugin-import-x import-x/no-useless-path-segments
//
// The two import-x rules get a memoizing copy of the resolver import-x uses by default. import-x only
// caches imports it FOUND, and it cannot find any `.ts`, `.tsx` or `@/` import, so every one of them
// repeated its file system search in every file (about half of the rule's time).
//
// Upstream files load on first use, so a run that never enables a rule pays nothing for it.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

// Packages hide their rule files behind `exports`; an absolute path to the file is not subject to it.
const packageDir = (name) => {
  for (const dir of require.resolve.paths(name)) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
  }
  throw new Error(`oxlint-frontend-plugin: cannot find package ${name}`);
};

const memo = new Map();
const once = (key, load) => {
  if (!memo.has(key)) memo.set(key, load());
  return memo.get(key);
};

const loadRuleFile = (pkg, file) =>
  once(`${pkg}/${file}`, () => {
    const mod = require(path.join(packageDir(pkg), 'lib', 'rules', `${file}.js`));
    return mod.default ?? mod;
  });
// unicorn builds its rule table from one index; the rule's own body loads lazily.
const loadUnicorn = (name) =>
  once(`eslint-plugin-unicorn/${name}`, () => {
    const plugin = require(path.join(packageDir('eslint-plugin-unicorn'), 'dist', 'index.js'));
    return (plugin.default ?? plugin).rules[name];
  });

// A derived context whose `settings` carry extra keys. The merged object is built once, so rules that
// hash the settings object (import-x) see the same object for every file.
const mergedSettings = new Map();
const withSettings = (key, context, extra) => {
  if (!mergedSettings.has(key)) mergedSettings.set(key, { ...context.settings, ...extra() });
  return Object.create(context, { settings: { value: mergedSettings.get(key) } });
};

// eslint-plugin-react reads `settings.react.version`. Oxlint's settings cannot say "detect", so the installed React version is detected here.
const reactSettings = (context) =>
  withSettings('react', context, () => ({
    react: { ...context.settings?.react, version: require('react/package.json').version },
  }));

// What import-x does by default when no resolver is configured: the unrs resolver, then the legacy
// `eslint-import-resolver-node`. Same two calls, same options, but the answer (found or not) is
// remembered per directory and specifier.
const importResolver = () =>
  once('import-x-resolver', () => {
    const dir = packageDir('eslint-plugin-import-x');
    const { createNodeResolver } = require(path.join(dir, 'lib', 'node-resolver.js'));
    const { resolveWithLegacyResolver } = require(
      path.join(dir, 'lib', 'utils', 'legacy-resolver-settings.js'),
    );
    const legacy = createRequire(path.join(dir, 'lib', 'x.js'))('eslint-import-resolver-node');
    const node = createNodeResolver({
      extensions: undefined,
      builtinModules: true,
      modules: undefined,
      symlinks: false,
    });
    const answers = new Map();
    return {
      interfaceVersion: 3,
      name: 'frontend-memoized-node',
      resolve(modulePath, sourceFile) {
        const key = `${path.dirname(sourceFile)}\0${modulePath}`;
        let answer = answers.get(key);
        if (answer === undefined) {
          answer = node.resolve(modulePath, sourceFile);
          if (!answer.found)
            answer = resolveWithLegacyResolver(legacy, undefined, modulePath, sourceFile);
          answer = answer?.found ? answer : { found: false };
          answers.set(key, answer);
        }
        return answer;
      },
    };
  });
const importSettings = (context) =>
  withSettings('import-x', context, () => ({ 'import-x/resolver-next': [importResolver()] }));

// Oxlint reads `meta` before `create` runs, so both come from the real rule through lazy getters.
// `wants(text, filename)` says whether the rule can report on this file at all; `settings` adjusts the
// context the rule sees; `filter` narrows which nodes reach the rule's own handlers.
const lazyRule = (load, { wants, settings, filter } = {}) => ({
  get meta() {
    return load().meta;
  },
  create(context) {
    if (wants && !wants(context.sourceCode.text, context.filename)) return {};
    const visitor = load().create(settings ? settings(context) : context);
    return filter ? filter(visitor) : visitor;
  },
});

// A component can only exist where there is JSX or a createElement call or a class/createClass component.
// JSX is impossible in `.ts`, so such files need one of those words to be worth checking.
const mayHoldComponent = (text, filename) =>
  /\.[jt]sx$/.test(filename) || /createElement|Component|createClass/.test(text);
// Every deprecated API, import and lifecycle method the rule knows is spelled with one of these.
const mayUseReactApis = (text) => /[Rr]eact|Component|createClass/.test(text);

export default {
  meta: { name: 'frontend', version: '1.0.0' },
  rules: {
    'react-prop-types': lazyRule(() => loadRuleFile('eslint-plugin-react', 'prop-types'), {
      wants: mayHoldComponent,
      settings: reactSettings,
    }),
    'react-no-deprecated': lazyRule(() => loadRuleFile('eslint-plugin-react', 'no-deprecated'), {
      wants: mayUseReactApis,
      settings: reactSettings,
    }),
    // Only `<X.Provider>` or `<X>` where X = createContext(...) are checked.
    'jsx-no-constructed-context-values': lazyRule(
      () => loadRuleFile('eslint-plugin-react', 'jsx-no-constructed-context-values'),
      {
        wants: (text) => /Provider|createContext/.test(text),
        settings: reactSettings,
      },
    ),
    // Only the `role` attribute is checked (the rule lowercases attribute names).
    'role-has-required-aria-props': lazyRule(
      () => loadRuleFile('eslint-plugin-jsx-a11y', 'role-has-required-aria-props'),
      {
        wants: (text) => /role/i.test(text),
      },
    ),
    'filename-case': lazyRule(() => loadUnicorn('filename-case')),
    // Only a call named forEach is reported.
    'no-for-each': lazyRule(() => loadUnicorn('no-for-each'), {
      wants: (text) => text.includes('forEach'),
    }),
    'no-return-await': lazyRule(() => loadRuleFile('eslint', 'no-return-await'), {
      wants: (text) => text.includes('await'),
    }),
    'import-order': lazyRule(() => loadRuleFile('eslint-plugin-import-x', 'order'), {
      settings: importSettings,
    }),
    'no-useless-path-segments': lazyRule(
      () => loadRuleFile('eslint-plugin-import-x', 'no-useless-path-segments'),
      {
        settings: importSettings,
      },
    ),
  },
};
