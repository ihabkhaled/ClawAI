/// <reference types="vite/client" />

/**
 * ADV-233 and ADV-234, threats A14, D01 and I10: the service only validates, stores and announces. No source file
 * may reach a shell, another process, a network client, a model client, git, a deploy, or another service's code.
 */
const SOURCES = import.meta.glob<string>(
  ['../../**/*.ts', '!../../generated/**', '!../../**/__tests__/**', '!../../**/*.spec.ts'],
  { query: '?raw', import: 'default', eager: true },
);

const FORBIDDEN_MODULES = [
  /^(?:node:)?(?:child_process|cluster|worker_threads|vm|tls|dns|dgram|http2|https)$/u,
  /^(?:axios|got|node-fetch|undici|superagent|ky|needle)$/u,
  /^(?:simple-git|isomorphic-git|nodegit|execa|shelljs|cross-spawn)$/u,
  /^(?:openai|@anthropic-ai\/.+|@google\/.+|@google-cloud\/.+|@nestjs\/axios)$/u,
  /^@claw\/shared-(?:ai|models|providers|crypto-keys)/u,
  /claw-(?:agent|chat|auth|billing|payment|coding|file|research|threads)-service/u,
];
/** A method such as `client.eval(` (the Redis script call) is not the global function. */
const FORBIDDEN_CALLS = [
  /(?<![.\w])eval\s*\(/u,
  /\bnew\s+Function\s*\(/u,
  /(?<![.\w])fetch\s*\(/u,
  /\bprocess\.binding\b/u,
];
/** The one file that may import `node:net`: it only asks whether a text is an IP address. */
const NET_USER = 'incident-address.utility.ts';
const RUNTIME_IMPORT = /^\s*(?:import|export)\s+(?!type\b)[^;]*?\sfrom\s+['"]([^'"]+)['"]/gmu;
const SIDE_EFFECT_IMPORT = /^\s*import\s+['"]([^'"]+)['"]/gmu;
const REQUIRE_CALL = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/gu;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu;

function withoutComments(source: string): string {
  return source.replaceAll(/\/\*[\s\S]*?\*\//gu, '').replaceAll(/^\s*\/\/.*$/gmu, '');
}

function importedModules(source: string): string[] {
  const code = withoutComments(source);
  return [RUNTIME_IMPORT, SIDE_EFFECT_IMPORT, REQUIRE_CALL, DYNAMIC_IMPORT].flatMap((pattern) =>
    [...code.matchAll(pattern)].map((match) => match[1] ?? ''),
  );
}

describe('the code of the service reaches nothing that can start work', () => {
  const files = Object.entries(SOURCES);

  it('reads the whole source tree, so a moved folder cannot hide from the check', () => {
    expect(files.length).toBeGreaterThan(80);
    expect(files.some(([name]) => name.endsWith('main.ts'))).toBe(true);
  });

  it('imports no process, network, model, git or deploy module and no other service', () => {
    const offenders = files.flatMap(([name, source]) =>
      importedModules(source)
        .filter((specifier) => FORBIDDEN_MODULES.some((pattern) => pattern.test(specifier)))
        .map((specifier) => `${name} imports ${specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it('lets only the address utility import node:net', () => {
    const users = files
      .filter(([, source]) => importedModules(source).includes('node:net'))
      .map(([name]) => name.split('/').at(-1));
    expect(users).toEqual([NET_USER]);
  });

  it('calls no eval, no dynamic function and no fetch', () => {
    const offenders = files.flatMap(([name, source]) =>
      FORBIDDEN_CALLS.filter((pattern) => pattern.test(withoutComments(source))).map(
        (pattern) => `${name} matches ${String(pattern)}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('would notice a forbidden import (the check itself works)', () => {
    const sample = [
      "import { exec } from 'node:child_process';",
      "import type { Agent } from 'node:https';",
      "const git = require('simple-git');",
      "// import axios from 'axios';",
    ].join('\n');
    expect(importedModules(sample)).toEqual(['node:child_process', 'simple-git']);
  });
});
