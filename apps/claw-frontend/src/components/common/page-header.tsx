import type { PageHeaderProps } from '@/types/component.types';

export function PageHeader({
  title,
  description,
  actions,
  badges,
}: PageHeaderProps): React.ReactElement {
  return (
    <div
      data-tour="page-header"
      className="mb-6 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between"
    >
      <div className="min-w-0 space-y-1 sm:grow sm:basis-72">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {badges ? <div className="flex flex-wrap items-center gap-2">{badges}</div> : null}
        </div>
        {description ? (
          <p className="text-muted-foreground text-sm sm:text-base">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div
          data-tour="page-header-actions"
          className="flex flex-wrap items-center gap-2 sm:max-w-full sm:shrink-0"
        >
          {actions}
        </div>
      ) : null}
    </div>
  );
}
