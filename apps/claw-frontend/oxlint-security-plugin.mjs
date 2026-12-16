// Oxlint JS plugin named `security`: the five eslint-plugin-security rules this workspace enables, loaded
// from the real package, so rule ids (and `eslint-disable security/...` comments) stay what they were.
// Each rule runs unchanged; the wrappers only skip work that cannot change a result:
//   - a file that never mentions the identifier a rule looks for gets an empty visitor, and
//   - detect-unsafe-regex only looks at literals that are regular expressions (upstream asks the
//     tokenizer for every literal in the file to find out; `node.regex` is the same answer).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const upstream = require('eslint-plugin-security');

const guard = (name, { wants, filter } = {}) => ({
  meta: upstream.rules[name].meta,
  create(context) {
    if (wants && !context.sourceCode.text.includes(wants)) return {};
    const visitor = upstream.rules[name].create(context);
    return filter ? filter(visitor) : visitor;
  },
});

export default {
  meta: { name: 'security', version: upstream.meta.version },
  rules: {
    'detect-non-literal-regexp': guard('detect-non-literal-regexp', { wants: 'RegExp' }),
    'detect-unsafe-regex': guard('detect-unsafe-regex', {
      filter: (visitor) => ({
        ...visitor,
        Literal: (node) => (node.regex ? visitor.Literal(node) : undefined),
      }),
    }),
    'detect-eval-with-expression': guard('detect-eval-with-expression', { wants: 'eval' }),
    'detect-no-csrf-before-method-override': guard('detect-no-csrf-before-method-override', {
      wants: 'express',
    }),
    'detect-possible-timing-attacks': guard('detect-possible-timing-attacks'),
  },
};
