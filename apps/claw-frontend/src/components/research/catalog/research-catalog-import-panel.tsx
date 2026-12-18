import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { RESEARCH_CATALOG_IMPORT_FILE_TYPES } from '@/constants/research-catalog-tools.constants';
import { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import { useResearchCatalogImport } from '@/hooks/research/use-research-catalog-import';
import { useResearchCatalogToolsText } from '@/hooks/research/use-research-catalog-tools-text';

/**
 * Import of probe results into the catalogue: paste or file, a preview that lists every problem per line, then the
 * write. The server scans the content like any upload (rule 73) and audits the import; this panel never reads a file
 * larger than the limit and never imports a paste that still has a problem.
 */
export function ResearchCatalogImportPanel(): React.ReactElement {
  const { text, fill } = useResearchCatalogToolsText();
  const importer = useResearchCatalogImport();
  const words = text.importer;
  const errors = importer.parse?.errors ?? [];
  const sites = importer.parse?.payload?.sites.length ?? 0;
  const canImport =
    importer.outcome === ResearchCatalogImportOutcome.PREVIEWED &&
    importer.summary?.dryRun === true &&
    errors.length === 0 &&
    sites > 0;
  const failure =
    importer.outcome === ResearchCatalogImportOutcome.IDLE ||
    importer.outcome === ResearchCatalogImportOutcome.PREVIEWED ||
    importer.outcome === ResearchCatalogImportOutcome.IMPORTED
      ? null
      : words.failures[importer.outcome];

  return (
    <div className="space-y-3 rounded border p-3" data-testid="research-catalog-import">
      <div>
        <h4 className="font-medium">{words.title}</h4>
        <p className="text-muted-foreground text-sm">{words.hint}</p>
      </div>
      <label className="block space-y-1 text-sm">
        <span>{words.pasteLabel}</span>
        <Textarea
          value={importer.text}
          onChange={(event) => importer.setText(event.target.value)}
          placeholder={words.pastePlaceholder}
          rows={6}
          dir="ltr"
          className="font-mono"
          data-testid="research-catalog-import-text"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span>{words.fileLabel}</span>
        <input
          type="file"
          accept={RESEARCH_CATALOG_IMPORT_FILE_TYPES}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file !== undefined) {
              void importer.loadFile(file);
            }
          }}
          data-testid="research-catalog-import-file"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={importer.isBusy || importer.text.trim() === ''}
          onClick={() => void importer.preview()}
          data-testid="research-catalog-import-preview"
        >
          {importer.isBusy ? words.working : words.preview}
        </Button>
        <Button
          disabled={importer.isBusy || !canImport}
          onClick={() => void importer.importNow()}
          data-testid="research-catalog-import-run"
        >
          {words.importNow}
        </Button>
        <Button variant="ghost" onClick={importer.clear}>
          {words.clear}
        </Button>
      </div>
      {importer.parse !== null && importer.parse.payload === null && errors.length === 0 ? (
        <p className="text-sm">{words.nothingToRead}</p>
      ) : null}
      {errors.length > 0 ? (
        <div
          role="alert"
          className="space-y-1 text-sm"
          data-testid="research-catalog-import-errors"
        >
          <p className="text-destructive">{fill(words.errorsFound, { count: errors.length })}</p>
          <ul className="list-disc ps-5">
            {errors.map((error) => (
              <li key={`${String(error.line)}-${error.problem}`}>
                {fill(words.lineProblem, {
                  line: error.line,
                  problem: words.problems[error.problem],
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {importer.summary !== null ? (
        <div
          role="status"
          className="space-y-1 text-sm"
          data-testid="research-catalog-import-summary"
        >
          <p>
            {importer.summary.dryRun === true
              ? fill(words.summary, {
                  count: importer.summary.received,
                  known: importer.summary.updated,
                  unknown: importer.summary.unknownDomains.length,
                })
              : fill(words.done, {
                  updated: importer.summary.updated,
                  unknown: importer.summary.unknownDomains.length,
                })}
          </p>
          {importer.summary.unknownDomains.length > 0 ? (
            <p className="text-muted-foreground" dir="ltr">
              {fill(words.unknownList, { domains: importer.summary.unknownDomains.join(', ') })}
            </p>
          ) : null}
        </div>
      ) : null}
      {failure === null ? null : (
        <p
          role="alert"
          className="text-destructive text-sm"
          data-testid="research-catalog-import-failure"
        >
          {failure}
        </p>
      )}
    </div>
  );
}
