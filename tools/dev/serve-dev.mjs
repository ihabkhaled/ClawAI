// Development only: builds the workspace, then runs the server IN THIS PROCESS.
//
// nodemon FORKS a plain node script (no `sh -c` between them), so this process is nodemon's direct
// child and the server at the same time: the restart signal reaches it, and nodemon starts the next
// one only after it has exited. The old script, `--exec "npm run build && node dist/main.js"`, made
// the server a grandchild behind a shell. The dev images have no `ps`, and nodemon's /proc fallback
// (pstree.remy) misses any child whose PID sorts before its parent's as text ("10049" < "9990"):
// the shell died, the old node lived on holding the port, the new one hit EADDRINUSE and the old
// code kept answering. See docs/08-runtime-devops/hot-reload-matrix.md.
//
// Production never runs this file: its images start `node dist/main.js`.

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { pathToFileURL } from 'node:url';

/** How long a stopping server may drain before it is ended. Inside Docker's 10 s stop window. */
const SHUTDOWN_GRACE_MS = 8_000;
const STOP_SIGNALS = ['SIGTERM', 'SIGINT'];
const POSIX = process.platform !== 'win32';

let build = null;
let stoppedBy = null;

/** Signals the build and everything it started: on POSIX it leads its own process group. */
function signalBuild(signal) {
  try {
    if (POSIX) {
      process.kill(-build.pid, signal);
    } else {
      build.kill(signal);
    }
  } catch {
    // Already gone.
  }
}

/** Resolves with the exit code of `npm run build`. */
function runBuild() {
  return new Promise((done) => {
    // A process group of its own on POSIX only: on Windows `detached` would open a console window.
    build = spawn('npm run build', {
      stdio: 'inherit',
      shell: true,
      detached: POSIX,
      windowsHide: true,
    });
    build.once('error', () => done(1));
    build.once('close', (code) => done(code ?? 1));
  });
}

function endBy(signal) {
  for (const name of STOP_SIGNALS) {
    process.removeListener(name, onStopSignal);
  }
  process.kill(process.pid, signal);
}

function onStopSignal(signal) {
  if (build !== null) {
    // Still building: stop the whole build, and leave only once it has gone, so two builds never
    // write dist/ at the same time.
    stoppedBy = signal;
    signalBuild('SIGTERM');
    setTimeout(() => signalBuild('SIGKILL'), SHUTDOWN_GRACE_MS).unref();
    return;
  }
  if (process.listenerCount(signal) === 1) {
    // The app does not handle this signal: keep Node's default and stop now.
    endBy(signal);
    return;
  }
  // The app is draining (shutdown hooks). An open stream can hold it for ever, and nodemon now
  // really waits for this process, so the drain gets a deadline.
  setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
}

// Registered before the app loads, so this listener runs first and can count the app's own.
for (const signal of STOP_SIGNALS) {
  process.on(signal, onStopSignal);
}

const code = await runBuild();
build = null;

if (stoppedBy !== null) {
  endBy(stoppedBy);
} else if (code !== 0) {
  // nodemon reports "app crashed" and waits for the next change, as before.
  process.exit(code);
} else {
  const entry = resolve(process.cwd(), 'dist/main.js');
  process.argv[1] = entry;
  await import(pathToFileURL(entry).href);
}
