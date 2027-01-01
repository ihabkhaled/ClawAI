// Gives every spec file a clean world although workers are reused (isolate: false in node-preset.mjs).
// Vitest runs setup files again for each spec file, so this takes a snapshot before the file and puts it back
// after. Each line below answers a leak found in this repository's own specs.
import { createRequire } from 'node:module';
import { afterAll, vi } from 'vitest';

// The code under test is evaluated again per file (module-level caches, singletons, counters). Packages in
// node_modules stay loaded: that is where the time is saved.
vi.resetModules();

/** The Logger class the specs use: Logger.overrideLogger(false) would silence it for every later file. */
function nestLogger() {
  try {
    return createRequire(`${process.cwd()}/package.json`)('@nestjs/common').Logger;
  } catch {
    return undefined; // A package without Nest.
  }
}

const env = { ...process.env };
const globals = Object.getOwnPropertyDescriptors(globalThis);
const logger = nestLogger();
const loggerState = logger && {
  staticInstanceRef: logger.staticInstanceRef,
  logLevels: logger.logLevels,
};
const isVitestInternal = (key) => /^(?:__vitest|\$\$)/iu.test(key);
// pdf.js and the Prisma client install these once, when they load. They stay loaded for the next file, so
// these stay too.
const LOAD_ONCE_GLOBALS = new Set([
  'DOMMatrix',
  'ImageData',
  'Path2D',
  'pdfjsLib',
  'pdfjsWorker',
  // arktype, which the Prisma 8 client loads, keeps its registry here.
  '$ark',
]);

/** Undo direct writes such as `global.fetch = stub`, which vi.unstubAllGlobals does not know about. */
function restoreGlobals() {
  for (const key of Object.getOwnPropertyNames(globalThis)) {
    if (isVitestInternal(key)) continue;
    const before = globals[key];
    const now = Object.getOwnPropertyDescriptor(globalThis, key);
    if (!before) {
      if (now.configurable && !LOAD_ONCE_GLOBALS.has(key)) delete globalThis[key];
    } else if (now.value !== before.value || now.get !== before.get || now.set !== before.set) {
      Object.defineProperty(globalThis, key, before);
    }
  }
}

/**
 * Real timers this file's own code starts. One left running fires inside a later file, where its mocks are gone.
 * Timers of node_modules are left alone: those packages stay loaded for the next file.
 */
const stopTimers = ['setInterval', 'setTimeout'].map((name) => {
  const real = globalThis[name];
  const started = new Set();
  const tracked = (...args) => {
    const timer = real(...args);
    const caller = new Error('caller').stack?.split('\n')[2] ?? '';
    if (!caller.includes('node_modules')) started.add(timer);
    return timer;
  };
  // Keeps util.promisify(setTimeout) working.
  for (const key of Object.getOwnPropertySymbols(real)) {
    Object.defineProperty(tracked, key, Object.getOwnPropertyDescriptor(real, key));
  }
  globalThis[name] = tracked;
  return () => {
    for (const timer of started) clearTimeout(timer);
  };
});

/** Undo direct writes such as `process.env.X = '1'`. */
function restoreEnv() {
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
}

afterAll(() => {
  vi.useRealTimers();
  for (const stop of stopTimers) stop();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreEnv();
  restoreGlobals();
  Object.assign(logger ?? {}, loggerState);
});
