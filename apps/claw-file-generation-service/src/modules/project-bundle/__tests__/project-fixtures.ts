import { projectBundleSettings } from '../settings/project-bundle.settings';
import type { ProjectLimits, ProjectRequest } from '../types/project.types';

export const limits: ProjectLimits = Object.fromEntries(
  Object.entries(projectBundleSettings.settings).map(([name, setting]) => [name, setting.default]),
) as ProjectLimits;

export const frame = (path: string, content: string): string =>
  `<<<CLAW_FILE ${path}>>>\n${content}\n<<<CLAW_END ${path}>>>\n`;

export function request(
  files: Record<string, string>,
  extra: Partial<ProjectRequest> & { manifest?: Record<string, unknown> } = {},
): ProjectRequest {
  const { manifest, ...rest } = extra;
  const paths = Object.keys(files);
  return {
    manifestText: JSON.stringify({
      title: 'Site',
      entry: paths.find((path) => path !== 'README.md') ?? 'README.md',
      files: paths.map((path) => ({ path })),
      ...manifest,
    }),
    batches: [
      Object.entries(files)
        .map(([path, content]) => frame(path, content))
        .join('\nchatter\n'),
    ],
    limits,
    ...rest,
  };
}

export const SITE: Record<string, string> = {
  'index.html':
    '<!doctype html><html lang="en"><head><link rel="stylesheet" href="css/style.css"></head><body><a href="menu.html">Menu</a><script type="module" src="js/app.js"></script></body></html>',
  'menu.html': '<!doctype html><p>Menu</p>',
  'css/style.css': 'body { margin: 0; }',
  'js/app.js': "import { greet } from './greet.js';\ngreet();",
  'js/greet.js': 'export function greet() {}',
  'README.md': '# Site\nOpen index.html.',
};
