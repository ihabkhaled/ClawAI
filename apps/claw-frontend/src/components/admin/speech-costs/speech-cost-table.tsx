import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { SpeechCostTableProps } from '@/types/speech-cost.types';

/** One breakdown. A narrow screen scrolls the table inside its own box, never the page. */
export function SpeechCostTable({ table }: SpeechCostTableProps): React.ReactElement {
  const headingId = `admin-speech-costs-${table.id}`;
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2">
      <h2 id={headingId} className="text-foreground text-base font-semibold">
        {table.title}
      </h2>
      <Table aria-labelledby={headingId}>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="px-3 text-start">
              {table.labelHeading}
            </TableHead>
            {table.columns.map((column) => (
              <TableHead key={column} scope="col" className="px-3 text-end">
                {column}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {table.rows.map((row) => (
            <TableRow key={row.key}>
              <th scope="row" className="px-3 py-3 text-start align-middle font-medium">
                <span dir={row.isTechnical ? 'ltr' : 'auto'} className="inline-block">
                  {row.label}
                </span>
              </th>
              {row.cells.map((cell, index) => (
                <TableCell key={table.columns[index]} className="px-3 py-3 text-end tabular-nums">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
