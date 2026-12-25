// Runs actionlint (with shellcheck) on the workflows before a push, when both programs are installed.
// CI always runs it. On 2026-12-25 an unquoted variable reached main because no local check read the
// shell inside a workflow. A machine without the programs prints SKIPPED: that is never a pass.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const TOOLS = ['actionlint', 'shellcheck'];

export function lintWorkflows(run = (cmd, args, options) => spawnSync(cmd, args, options)) {
  const missing = TOOLS.filter(
    (tool) => run(tool, ['--version'], { stdio: 'ignore' }).status !== 0,
  );
  if (missing.length > 0) {
    console.log(`workflow-lint: SKIPPED, not installed: ${missing.join(', ')}. CI runs it.`);
    return 0;
  }
  const { status } = run('actionlint', [], { stdio: 'inherit' });
  if (status === 0) console.log('workflow-lint: OK');
  return status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(lintWorkflows());
}
