import type { SpeechCostTotalsProps } from '@/types/speech-cost.types';

/** The period's totals: the money, then how the calls ended. */
export function SpeechCostTotalsCards({ cards }: SpeechCostTotalsProps): React.ReactElement {
  return (
    <dl
      className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7"
      data-testid="admin-speech-cost-totals"
    >
      {cards.map((card) => (
        <div key={card.id} className="border-border bg-card min-w-0 rounded-lg border p-3">
          <dt className="text-muted-foreground text-xs">{card.label}</dt>
          <dd className="text-foreground text-xl font-semibold break-words">{card.value}</dd>
          {card.notes.map((note) => (
            <dd key={note} className="text-muted-foreground mt-1 text-xs">
              {note}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}
