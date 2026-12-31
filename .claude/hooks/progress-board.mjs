// SessionStart: every new chat or window opens with the progress board (rules/79).
// Always exits 0 and never prints a stack trace: a missing or broken board is one short line.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const board = join('.clawai-lab', 'progress', 'board.json');
const boardCommand = /"progress:board":\s*"node ([^\s"]+)/;

/** The nearest folder, from here upwards, whose package.json draws the board. */
function findRoot(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    try {
      const found = readFileSync(join(dir, 'package.json'), 'utf8').match(boardCommand);
      if (found) return { dir, script: found[1] };
    } catch {
      // no readable package.json here: keep walking up
    }
    if (dirname(dir) === dir) return undefined;
  }
}

console.log(
  'PROGRESS BOARD (rules/79): open your FIRST reply with this board in a text block, then at most 5 short lines. Update ' +
    board.replaceAll('\\', '/') +
    ' as work moves and redraw with `npm run progress:board`; never draw it by hand.',
);

const root = findRoot(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
if (!root || !existsSync(join(root.dir, root.script))) {
  console.log(
    'The board script was not found; run `npm run progress:board` from the repository root.',
  );
} else if (!existsSync(join(root.dir, board))) {
  console.log('No board file yet: create it, then run `npm run progress:board`.');
} else {
  try {
    console.log(
      execFileSync('node', [root.script, board, '--detail'], {
        cwd: root.dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  } catch {
    console.log(
      'The board file is broken and could not be drawn; fix it and run `npm run progress:board`.',
    );
  }
}
