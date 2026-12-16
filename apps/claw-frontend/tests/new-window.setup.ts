// Runs first for every spec file: gives it a window of its own (see tests/jsdom-environment.ts).
// Symbol.for, so this file and the environment module meet without importing each other.
const renewWindow = (globalThis as Record<symbol, (() => Promise<void>) | undefined>)[
  Symbol.for('claw.frontend.test.renewWindow')
];

await renewWindow?.();

export {}; // Makes this a module, which top-level await needs.
