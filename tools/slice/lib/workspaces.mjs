// Which concern a changed file belongs to. A slice is one concern, so the
// summary groups files the way the monorepo is organised: one group per
// workspace (apps/<x>, packages/<x>), one per other top-level directory, and
// the lockfile on its own because a lockfile slice must run alone.
export const LOCKFILE = 'package-lock.json';
const WORKSPACE_ROOTS = new Set(['apps', 'packages']);

/** The group a repo-relative path belongs to. */
export function groupOf(path) {
  const parts = path.replace(/\\/g, '/').split('/');
  if (parts.length === 1) return path === LOCKFILE ? 'lockfile' : '(root)';
  if (WORKSPACE_ROOTS.has(parts[0]) && parts.length > 2) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

export function isWorkspaceGroup(group) {
  return WORKSPACE_ROOTS.has(group.split('/')[0]) && group.includes('/');
}

/** A package manifest: the only files that legitimately travel with a lockfile change. */
export function isManifest(path) {
  return path === 'package.json' || path.endsWith('/package.json');
}

/** { group: count } sorted by group name. */
export function summarize(files) {
  const counts = new Map();
  for (const file of files) counts.set(groupOf(file), (counts.get(groupOf(file)) ?? 0) + 1);
  return Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/** True when `path` is `prefix` itself or inside it (a prefix never matches half a directory name). */
export function underPrefix(path, prefix) {
  const clean = prefix.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  return path === clean || path.startsWith(`${clean}/`);
}
