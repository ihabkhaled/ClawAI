import { dropLinkTargets } from './drop-link-targets.utility';

export function publicationExcerpt(markdown: string): string {
  const withoutBlocks = markdown
    .replace(/^---[\s\S]*?---\s*/u, '')
    .replaceAll(/^#{1,6}\s+.*$/gmu, '')
    .replaceAll(/```[\s\S]*?```/gu, '');
  return dropLinkTargets(withoutBlocks)
    .replaceAll(/https?:\/\/\S+/gu, '')
    .replaceAll(/[>*_`~]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, 280);
}
