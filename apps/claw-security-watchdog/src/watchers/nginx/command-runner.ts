import { execFile } from 'node:child_process';

import type { CommandResult, CommandRunner } from './types';

/**
 * The one place in this watcher that actually shells out (to read the running container's
 * config via `docker exec`). Everything that needs a `CommandRunner` in production gets this;
 * tests always inject a fake instead so no test ever touches a real process.
 */
export function createDefaultCommandRunner(): CommandRunner {
  return (command, args) =>
    new Promise<CommandResult>((resolve) => {
      execFile(
        command,
        [...args],
        { timeout: 10_000, maxBuffer: 1024 * 1024 },
        (error, stdout, stderr) => {
          let exitCode = 0;
          if (error) {
            const code = (error as NodeJS.ErrnoException).code;
            exitCode = typeof code === 'number' ? code : 1;
          }
          resolve({ stdout: stdout.toString(), stderr: stderr.toString(), exitCode });
        },
      );
    });
}
