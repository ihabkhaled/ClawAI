import { describe, expect, it } from 'vitest';

import { projectBundleSettings } from '../settings/project-bundle.settings';
import { buildProjectBundle } from '../utilities/project-build.utility';
import { referenceIssues } from '../utilities/reference-check.utility';
import { syntaxProblem } from '../utilities/syntax-check.utility';
import type { ProjectLimits } from '../types/project.types';
import { request } from './project-fixtures';
import { cpuMs } from '../../../common/utilities/__tests__/cpu-time.fixtures';

// The files an admin may allow go up to 2 MB: the checks must stay near-linear on all of it.
const SOON_MS = 3000;

describe('a file made to use up the checks', () => {
  it('reads 56,000 imports in one script without growing with the square', () => {
    const started = cpuMs();

    const problem = syntaxProblem('a.js', 'import "./x";\n'.repeat(56_000));

    expect(problem).toBeNull();
    expect(cpuMs() - started).toBeLessThan(SOON_MS);
  });

  it('lists 200,000 addresses of one style rule without overflowing a call', () => {
    const css = `a{background:${'url(x.png) '.repeat(200_000)}}`;

    const { issues } = referenceIssues(new Map([['a.css', css]]), []);

    expect(issues.length).toBeGreaterThan(0);
  });

  it.each([
    ['broken addresses in a style sheet', 'a.css', 'a{b:url(x.png)}'.repeat(130_000)],
    ['calls that name a file that is not there', 'a.js', 'require("./x");'.repeat(130_000)],
  ])('lists 130,000 problems of %s without overflowing a call', async (_name, path, content) => {
    const allowed = Object.fromEntries(
      Object.entries(projectBundleSettings.settings).map(([key, setting]) => [
        key,
        typeof setting.default === 'boolean' ? setting.default : (setting as { max: number }).max,
      ]),
    ) as ProjectLimits;

    const result = await buildProjectBundle(
      request({ 'index.html': '<!doctype html>', [path]: content }, { limits: allowed }),
    );

    expect(result).toMatchObject({ ok: false, reason: 'VERIFY_FAILED' });
  });
});
