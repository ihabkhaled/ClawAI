import { Input } from '@/components/ui/input';
import type { ResearchNumberFieldProps } from '@/types/research-governance.types';

/** A labelled number box. The text is kept as typed; the form validates it. */
export function ResearchNumberField({
  id,
  label,
  value,
  onChange,
  step,
  min,
  max,
  error,
}: ResearchNumberFieldProps): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-muted-foreground text-xs">
        {label}
      </label>
      <Input
        id={id}
        name={id}
        data-testid={id}
        type="number"
        inputMode="decimal"
        dir="ltr"
        step={step}
        min={min}
        max={max}
        value={value}
        aria-invalid={error !== undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error === undefined ? null : (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </div>
  );
}
