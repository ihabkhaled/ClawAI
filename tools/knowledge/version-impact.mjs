// Derive a documentation declaration from both Git blobs. Actor names, PR
// labels and subject lines cannot establish that a change only updates pins.
import { isDeepStrictEqual } from 'node:util';
import { git, readBlobs } from '../lib/git.mjs';

const sections = new Set([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]);
const spec = /^(?:npm:(?:@[\w.-]+\/)?[\w.-]+@)?[~^]?\d+\.\d+\.\d+(?:-[\w.-]+)?$/u;

function versionsOnly(before, after) {
  if (
    !before ||
    !after ||
    !isDeepStrictEqual(Object.keys(before).sort(), Object.keys(after).sort())
  )
    return false;
  return Object.keys(before).every((key) => {
    const a = before[key],
      b = after[key];
    if (isDeepStrictEqual(a, b)) return true;
    if (sections.has(key)) {
      if (!a || !b || !isDeepStrictEqual(Object.keys(a).sort(), Object.keys(b).sort()))
        return false;
      return Object.keys(a).every(
        (name) =>
          a[name] === b[name] ||
          (typeof a[name] === 'string' &&
            typeof b[name] === 'string' &&
            spec.test(a[name]) &&
            spec.test(b[name]) &&
            a[name].replace(/[~^]?\d+\.\d+\.\d+(?:-[\w.-]+)?$/u, '') ===
              b[name].replace(/[~^]?\d+\.\d+\.\d+(?:-[\w.-]+)?$/u, '')),
      );
    }
    return key === 'version' && spec.test(a) && spec.test(b);
  });
}

function pinShape(source, action) {
  return source
    .split('\n')
    .map((line) =>
      action
        ? line.replace(
            /^(\s*(?:-\s+)?uses:\s*[\w./-]+@)[0-9a-f]{40}(\s+#\s*v?)\d+\.\d+\.\d+\s*$/u,
            '$1PIN$2VERSION',
          )
        : line.replace(
            /^(\s*FROM\s+(?:--platform=\S+\s+)?[\w./-]+)(?::[\w.-]+)?(?:@sha256:[0-9a-f]{64})?(\s+AS\s+\S+)?\s*$/iu,
            '$1:PIN$2',
          ),
    )
    .join('\n');
}

export function versionFile(file, before, after) {
  if (!before || !after || before === after) return false;
  if (/^(?:(?:apps|packages)\/[\w.-]+\/|agent-cli\/)?package\.json$/u.test(file)) {
    return versionsOnly(JSON.parse(before), JSON.parse(after));
  }
  if (/^(?:agent-cli\/)?package-lock\.json$/u.test(file)) {
    const a = JSON.parse(before),
      b = JSON.parse(after);
    return Boolean(
      a.packages && b.packages && a.name === b.name && a.lockfileVersion === b.lockfileVersion,
    );
  }
  const action = /^\.github\/(?:workflows\/[^/]+|actions\/.+\/action)\.ya?ml$/u.test(file);
  if (!action && !/^(?:apps\/[\w.-]+\/)?Dockerfile(?:\.[\w.-]+)?$/u.test(file)) return false;
  return pinShape(before, action) === pinShape(after, action);
}

export function versionDeclaration(message, files, sha, from = sha && sha + '^') {
  if (!files.length || /^\s*Docs:/mu.test(message)) return message;
  const base = sha ? from : 'HEAD';
  const args = sha ? [base, sha] : ['--cached', base];
  // Reject additions, renames, deletes and file-mode changes.
  if (git(['diff', '--summary', ...args])) return message;
  if (!files.every((f) => /(?:package(?:-lock)?\.json|Dockerfile(?:\.[\w.-]+)?|\.ya?ml)$/u.test(f)))
    return message;
  const head = sha ?? '';
  const blobs = readBlobs(files.flatMap((file) => [base + ':' + file, head + ':' + file]));
  if (
    !files.every((file) =>
      versionFile(file, blobs.get(base + ':' + file), blobs.get(head + ':' + file)),
    )
  )
    return message;
  const declaration =
    'Docs: none — only dependency pins, release versions or lock resolution changed';
  console.log('docs:impact derived for ' + (sha?.slice(0, 10) ?? 'index') + ' — ' + declaration);
  return message + '\n\n' + declaration;
}
