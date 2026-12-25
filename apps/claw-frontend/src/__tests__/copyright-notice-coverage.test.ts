import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

// Guards the licence condition "the copyright notice is visible everywhere" (ADR-316, LICENSE).
//
// It does not check a list of today's files. It finds every layout, header, footer, side navigation,
// drawer and error page by name (and every component that renders a <footer>), so a new one fails
// here until it renders <CopyrightNotice /> or is added to INHERITS with the reason it needs none.

const SOURCE_ROOT = join(__dirname, '..');
const PUBLIC_ROOT = join(SOURCE_ROOT, '..', 'public');
const MAINTENANCE_PAGE = join(
  SOURCE_ROOT,
  '..',
  '..',
  '..',
  'infra',
  'nginx',
  'public-tls',
  'maintenance.html',
);

const NOTICE = /<CopyrightNotice(Link)?[\s/>]/u;
const CHROME_NAME =
  /(^|[-/])(layout|template|header|footer|sidebar|sidenav|side-nav|topbar|nav|drawer|mobile-menu|shell)\.tsx$/iu;
const ROUTE_CHROME = /(^|\/)(not-found|error|global-error)\.tsx$/u;

/** Files that show the notice through a component they always render. */
const RENDERS_THROUGH: Record<string, readonly string[]> = {
  'app/(marketing)/layout.tsx': ['<MarketingHeader', '<MarketingFooter'],
  'app/(portal)/layout.tsx': ['<PortalShell'],
};

const IN_PORTAL = 'inside the signed-in shell, whose sidebar and top bar carry it';
const PAGE_PART = 'a part of a page whose layout carries it, not site chrome';

/** Files that need no notice of their own, each with the reason. */
const INHERITS: Record<string, string> = {
  'app/layout.tsx': 'the document root: each route group renders its own, so it is never doubled',
  'app/(portal)/admin/security/watchdog/layout.tsx': IN_PORTAL,
  'app/(portal)/board/layout.tsx': IN_PORTAL,
  'app/(portal)/models/layout.tsx': IN_PORTAL,
  'app/(portal)/observability/layout.tsx': IN_PORTAL,
  'app/(portal)/chat/error.tsx': IN_PORTAL,
  'app/(portal)/context/error.tsx': IN_PORTAL,
  'app/(portal)/memory/error.tsx': IN_PORTAL,
  'app/(portal)/workspace/error.tsx': IN_PORTAL,
  'components/layout/mobile-bottom-nav.tsx':
    'a fixed-height tab bar; the top bar on the same screen carries it',
  'components/admin/registry-settings/registry-settings-scope-nav.tsx': PAGE_PART,
  'components/admin/feedback/admin-feedback-sort-header.tsx': PAGE_PART,
  'components/admin/watchdog/watchdog-sort-header.tsx':
    'a table column header, inside the signed-in shell',
  'components/chat/chat-thread-shell.tsx': IN_PORTAL,
  'components/chat/orchestration/orchestration-page-header.tsx': IN_PORTAL,
  'components/chat/orchestration/orchestration-page-shell.tsx': IN_PORTAL,
  'components/chat/virtualized-messages-footer.tsx': PAGE_PART,
  'components/chat/virtualized-messages-header.tsx': PAGE_PART,
  'components/chat/runtime-progress/RuntimeRawEventsDrawer.tsx': PAGE_PART,
  'components/common/page-header.tsx': PAGE_PART,
  'components/common/select-group-header.tsx': PAGE_PART,
  'components/local-frontier/downloads-drawer.tsx': IN_PORTAL,
  'components/marketing/shared/editorial-page-shell.tsx': PAGE_PART,
  'components/marketing/shared/editorial-section-nav.tsx': PAGE_PART,
  'components/observability/pages/observability-nav.tsx': IN_PORTAL,
  'components/observability/pages/observability-shell.tsx': IN_PORTAL,
  'components/plugins/plugins-nav.tsx': IN_PORTAL,
  'components/routing/decision-detail-drawer.tsx': IN_PORTAL,
  'components/routing/router-model-detail-drawer.tsx': IN_PORTAL,
  'components/video-project/video-project-header.tsx': PAGE_PART,
};

function tsxFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : tsxFiles(fullPath);
    }
    return entry.name.endsWith('.tsx') ? [fullPath] : [];
  });
}

const toKey = (file: string): string => relative(SOURCE_ROOT, file).split(sep).join('/');

/** Comments are removed so a notice that was commented out does not count. */
const code = (key: string): string =>
  readFileSync(join(SOURCE_ROOT, key), 'utf8')
    .replaceAll(/\/\*[\s\S]*?\*\//gu, '')
    .replaceAll(/^\s*\/\/.*$/gmu, '');

const ALL_FILES = ['app', 'components']
  .flatMap((root) => tsxFiles(join(SOURCE_ROOT, root)))
  .map((file) => toKey(file));

const SURFACES = ALL_FILES.filter(
  (key) =>
    CHROME_NAME.test(key) ||
    (key.startsWith('app/') && ROUTE_CHROME.test(key)) ||
    (!key.startsWith('components/ui/') && /<footer[\s>]/u.test(code(key))),
);

function showsNotice(key: string): boolean {
  const source = code(key);
  const delegates = RENDERS_THROUGH[key];
  return delegates === undefined
    ? NOTICE.test(source)
    : delegates.every((tag) => source.includes(tag));
}

describe('copyright notice coverage', () => {
  it('finds the surfaces it is meant to guard', () => {
    expect(SURFACES).toEqual(
      expect.arrayContaining([
        'components/layout/sidebar.tsx',
        'components/layout/topbar.tsx',
        'components/marketing/marketing-header.tsx',
        'components/marketing/marketing-footer.tsx',
        'app/(auth)/layout.tsx',
        'app/not-found.tsx',
      ]),
    );
  });

  it('shows the notice on every layout, header, footer, side navigation and error page', () => {
    const missing = SURFACES.filter((key) => !(key in INHERITS) && !showsNotice(key));

    expect(missing).toEqual([]);
  });

  // Named one by one: these carry the notice for everything else, so none may move to INHERITS.
  it.each([
    'components/layout/sidebar.tsx',
    'components/layout/topbar.tsx',
    'components/layout/portal-shell.tsx',
    'components/marketing/marketing-header.tsx',
    'components/marketing/marketing-footer.tsx',
    'components/marketing/marketing-mobile-menu.tsx',
    'components/chat/thread-list-drawer.tsx',
    'components/chat-shares/public-shared-chat-header.tsx',
    'components/chat-shares/public-shared-chat-footer.tsx',
    'components/auth/login-branding-panel.tsx',
    'components/auth/auth-mobile-intro.tsx',
    'app/(auth)/layout.tsx',
    'app/(payment)/layout.tsx',
    'app/error.tsx',
    'app/global-error.tsx',
    'app/not-found.tsx',
  ])('keeps the notice in %s', (key) => {
    expect(NOTICE.test(code(key))).toBe(true);
  });

  it('keeps the exemption list free of files that no longer exist', () => {
    const stale = [...Object.keys(INHERITS), ...Object.keys(RENDERS_THROUGH)].filter(
      (key) => !ALL_FILES.includes(key),
    );

    expect(stale).toEqual([]);
  });

  it('gives every route group a layout, and puts no page outside a group', () => {
    const groups = readdirSync(join(SOURCE_ROOT, 'app'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('('))
      .map((entry) => `app/${entry.name}/layout.tsx`);
    const loosePages = ALL_FILES.filter(
      (key) => key.startsWith('app/') && key.endsWith('page.tsx') && !key.startsWith('app/('),
    );

    expect(groups.filter((layout) => !ALL_FILES.includes(layout))).toEqual([]);
    expect(loosePages).toEqual([]);
  });

  it.each([join(PUBLIC_ROOT, 'offline.html'), MAINTENANCE_PAGE])(
    'keeps the notice and its link on the static page %s',
    (file) => {
      const html = readFileSync(file, 'utf8');

      expect(html).toContain('© 2026 ClawAI (claw-ai.co). All rights reserved.');
      expect(html).toContain('href="https://claw-ai.co"');
    },
  );
});
