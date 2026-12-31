import type { InPageLinkNode } from '@/types/markdown.types';

/** What `rehype-sanitize` puts in front of every id, and not in front of the links to it. */
const SANITIZED_PREFIX = 'user-content-';

function walk(node: InPageLinkNode, visit: (node: InPageLinkNode) => void): void {
  visit(node);
  for (const child of node.children ?? []) {
    walk(child, visit);
  }
}

/**
 * Gives every id in one answer that answer's own scope and points its `#` links at them, so a
 * footnote jumps to the note of the same answer. A link to an id that is not there stays as written.
 */
export function rehypeInPageLinks({ scope }: { scope: string }) {
  return (tree: InPageLinkNode): void => {
    const renamed = new Map<string, string>();
    walk(tree, (node) => {
      const id = node.properties?.['id'];
      if (node.properties === undefined || typeof id !== 'string') {
        return;
      }
      const next = `${id}-${scope}`;
      node.properties['id'] = next;
      renamed.set(id, next);
      if (id.startsWith(SANITIZED_PREFIX)) {
        renamed.set(id.slice(SANITIZED_PREFIX.length), next);
      }
    });
    walk(tree, (node) => {
      const href = node.properties?.['href'];
      if (node.properties === undefined || typeof href !== 'string' || !href.startsWith('#')) {
        return;
      }
      const target = renamed.get(href.slice(1));
      if (target !== undefined) {
        node.properties['href'] = `#${target}`;
      }
    });
  };
}
