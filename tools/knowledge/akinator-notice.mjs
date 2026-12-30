// Rule 65: every file an agent reads as instructions says Akinator is always on. This lists the ones that do not.
import { listFiles, readText, repoPath, walkFiles, toRel } from '../lib/repo.mjs';
import { MODEL_ROUTERS } from './render-model-routers.mjs';

const NOTICE = /65-akinator-runs-on-every-change\.md/u;

const ROUTERS = [
  'AGENTS.md',
  'CLAUDE.md',
  '.cursorrules',
  '.github/copilot-instructions.md',
  'rules/README.md',
  'rules/00-non-negotiable-rules.md',
  'skills/00-index.md',
  'context/README.md',
  'context/task-router.md',
];

/** Every instruction file in this repository that must carry the notice. The submodule carries its own. */
export function instructionFiles() {
  const perDir = ['apps', 'packages'].flatMap((dir) =>
    walkFiles(repoPath(dir), (rel) => /\/(?:CLAUDE|AGENTS)\.md$/u.test(rel))
      .map(toRel)
      .filter((rel) => !rel.startsWith('apps/claw-coding-agent/')),
  );
  const agents = listFiles(repoPath('agents'))
    .filter((file) => file.endsWith('.md'))
    .map((file) => `agents/${file}`);
  return [...ROUTERS, ...Object.keys(MODEL_ROUTERS), ...agents, ...perDir];
}

export function checkAkinatorNotice(
  files = instructionFiles(),
  read = (rel) => readText(repoPath(rel)),
) {
  return files
    .filter((rel) => !NOTICE.test(read(rel) ?? ''))
    .map(
      (rel) =>
        `no Akinator always-on line: ${rel} must link rules/65-akinator-runs-on-every-change.md`,
    );
}
