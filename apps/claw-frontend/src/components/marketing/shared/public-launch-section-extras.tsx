import type { PublicLaunchSectionExtrasProps } from '@/types/public-launch-content.types';

/**
 * The optional list and links under a launch-page section (the privacy page's YouTube section uses both).
 * Direction and language come from the document, so the list and the links follow the page in right-to-left
 * languages; the links are real anchors that open in a new tab with rel noopener.
 */
export function PublicLaunchSectionExtras({
  items,
  links,
}: PublicLaunchSectionExtrasProps): React.ReactElement | null {
  const hasItems = items !== undefined && items.length > 0;
  const hasLinks = links !== undefined && links.length > 0;
  if (!hasItems && !hasLinks) {
    return null;
  }

  return (
    <>
      {hasItems ? (
        <ul className="text-muted-foreground mt-4 max-w-3xl list-disc space-y-3 ps-6 text-base leading-8">
          {items.map((item) => (
            <li key={item.label}>
              <strong className="text-foreground block font-semibold">{item.label}</strong>
              {item.text}
            </li>
          ))}
        </ul>
      ) : null}
      {hasLinks ? (
        <ul className="mt-4 flex max-w-3xl flex-wrap gap-x-6 gap-y-2 text-base">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary focus-visible:ring-ring touch:py-2 inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:ring-2 focus-visible:outline-none"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
