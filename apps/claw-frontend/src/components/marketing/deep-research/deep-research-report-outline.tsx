import type { DeepResearchReportOutlineProps } from '@/types/deep-research-marketing.types';

/**
 * The outline every report follows, drawn as a page of an example document. It is a layout, not a
 * report: no finding, quote or figure is shown, and the label says "example" in the visitor's own
 * language. Logical spacing and borders only, so it mirrors in Arabic and Persian.
 */
export function DeepResearchReportOutline({
  label,
  items,
}: DeepResearchReportOutlineProps): React.ReactElement {
  return (
    <figure
      className="border-border bg-card my-6 rounded-xl border p-5 sm:p-6"
      data-testid="deep-research-report-outline"
    >
      <figcaption className="text-muted-foreground border-border mb-4 border-b pb-3 text-xs font-semibold tracking-wide uppercase">
        {label}
      </figcaption>
      <ol className="m-0 flex list-none flex-col gap-4 p-0">
        {items.map((item, index) => (
          <li key={item.title} className="border-primary border-s-2 ps-4">
            <p className="text-foreground m-0 font-semibold">
              <span aria-hidden="true" className="text-primary me-2">
                {index + 1}
              </span>
              {item.title}
            </p>
            <p className="text-muted-foreground m-0 mt-1">{item.body}</p>
          </li>
        ))}
      </ol>
    </figure>
  );
}
