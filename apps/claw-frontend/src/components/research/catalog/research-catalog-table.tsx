import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useResearchCatalogText } from '@/hooks/research/use-research-catalog-text';
import type { ResearchCatalogTableProps } from '@/types/research-catalog.types';

/** One page of catalogue sites with their last probe and the row actions. */
export function ResearchCatalogTable({
  rows,
  probingId,
  onProbe,
  onEdit,
  onToggle,
}: ResearchCatalogTableProps): React.ReactElement {
  const { text } = useResearchCatalogText();
  return (
    <Table data-testid="research-catalog-table">
      <TableHeader>
        <TableRow>
          <TableHead>{text.columns.site}</TableHead>
          <TableHead>{text.columns.type}</TableHead>
          <TableHead>{text.columns.countries}</TableHead>
          <TableHead>{text.columns.languages}</TableHead>
          <TableHead>{text.columns.label}</TableHead>
          <TableHead>{text.columns.verdict}</TableHead>
          <TableHead>{text.columns.feed}</TableHead>
          <TableHead>{text.columns.actions}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((source) => (
          <TableRow key={source.id} data-testid={`research-catalog-row-${source.domain}`}>
            <TableCell className="font-medium" dir="ltr">
              {source.domain}
              {source.enabled ? null : (
                <span className="text-muted-foreground ms-2 text-xs">{text.statusOff}</span>
              )}
            </TableCell>
            <TableCell>{text.types[source.sourceType]}</TableCell>
            <TableCell dir="ltr">{source.countries.join(', ')}</TableCell>
            <TableCell dir="ltr">{source.languages.join(', ')}</TableCell>
            <TableCell>{text.labels[source.ownershipLabel]}</TableCell>
            <TableCell>
              {source.lastVerdict === null ? text.unprobed : text.verdicts[source.lastVerdict]}
            </TableCell>
            <TableCell className="max-w-48 truncate" dir="ltr">
              {source.feedUrl ?? text.noFeed}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={probingId === source.id}
                  onClick={() => onProbe(source)}
                  data-testid={`research-catalog-probe-${source.domain}`}
                >
                  {probingId === source.id ? text.probing : text.probeNow}
                </Button>
                <Button size="sm" variant="outline" onClick={() => onEdit(source)}>
                  {text.edit}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => onToggle(source)}>
                  {source.enabled ? text.switchOff : text.switchOn}
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
