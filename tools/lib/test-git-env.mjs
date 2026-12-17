// Import this first in every test that creates a git repository (guarded by
// tools/__tests__/hook-git-env.test.mjs): the test may run inside a git hook.
import { dropHookGitEnv } from './hook-git-env.mjs';

dropHookGitEnv();
