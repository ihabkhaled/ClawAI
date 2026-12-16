// The jsdom environment of Vitest, with one addition: a spec file can ask for a brand new window.
//
// With isolate: false a worker is reused for many spec files and Vitest creates the window once per worker.
// Everything a file does to the page (listeners, focus, timers jsdom started, `window.matchMedia = ...`) would
// then reach the next file. tests/new-window.setup.ts calls the function below at the start of every file
// instead, which costs a few milliseconds and removes the whole class of leaks, not just the ones found so far.
import { builtinEnvironments, type Environment } from 'vitest/runtime';

const jsdom = builtinEnvironments.jsdom;

export default {
  ...jsdom,
  name: 'claw-jsdom',
  async setup(global, options) {
    // jsdom's setup replaces these and its teardown leaves them replaced; the next setup would build its
    // wrapper on the previous wrapper, one level deeper per file, until the call stack overflows.
    const { Request, URL } = global;
    let current = await jsdom.setup(global, options);
    let unused = true; // The window just built is for the first file, so that file keeps it.
    (global as Record<symbol, unknown>)[Symbol.for('claw.frontend.test.renewWindow')] =
      async () => {
        if (unused) {
          unused = false;
          return;
        }
        await current.teardown(global);
        Object.assign(global, { Request, URL });
        current = await jsdom.setup(global, options);
      };
    return { teardown: (g) => current.teardown(g) };
  },
} satisfies Environment;
