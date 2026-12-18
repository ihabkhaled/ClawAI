import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ResearchReadingBlockError } from '@/enums/research-reading-block-error.enum';
import { useResearchCatalogToolsText } from '@/hooks/research/use-research-catalog-tools-text';
import { useResearchReadingBlocks } from '@/hooks/research/use-research-reading-blocks';

/** The block list: a domain added here (and its subdomains) is refused by every reader at once. For removal requests. */
export function ResearchReadingBlockPanel(): React.ReactElement {
  const { text } = useResearchCatalogToolsText();
  const blocks = useResearchReadingBlocks(true);
  const words = text.block;

  return (
    <div className="space-y-3 rounded border p-3" data-testid="research-reading-blocks">
      <div>
        <h4 className="font-medium">{words.title}</h4>
        <p className="text-muted-foreground text-sm">{words.description}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span>{words.domainLabel}</span>
          <Input
            value={blocks.values.domain}
            onChange={(event) => blocks.setField('domain', event.target.value)}
            dir="ltr"
            data-testid="research-reading-block-domain"
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>{words.reasonLabel}</span>
          <Input
            value={blocks.values.reason}
            maxLength={200}
            onChange={(event) => blocks.setField('reason', event.target.value)}
            data-testid="research-reading-block-reason"
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>{words.referenceLabel}</span>
          <Input
            value={blocks.values.reference}
            maxLength={200}
            onChange={(event) => blocks.setField('reference', event.target.value)}
            data-testid="research-reading-block-reference"
          />
        </label>
      </div>
      <Button
        disabled={!blocks.canAdd || blocks.isSaving}
        onClick={() => void blocks.add()}
        data-testid="research-reading-block-add"
      >
        {words.add}
      </Button>
      {blocks.error === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {blocks.error === ResearchReadingBlockError.EXISTS ? words.exists : words.failed}
        </p>
      )}
      {blocks.isError ? (
        <p role="alert" className="text-destructive text-sm">
          {words.loadFailed}
        </p>
      ) : null}
      {!blocks.isLoading && !blocks.isError && blocks.blocks.length === 0 ? (
        <p className="text-muted-foreground text-sm">{words.empty}</p>
      ) : null}
      {blocks.blocks.length > 0 ? (
        <table className="w-full text-sm" data-testid="research-reading-block-list">
          <thead>
            <tr className="text-start">
              <th className="text-start">{words.columns.domain}</th>
              <th className="text-start">{words.columns.reason}</th>
              <th className="text-start">{words.columns.reference}</th>
              <th className="text-start">{words.columns.added}</th>
              <th className="text-start">{words.columns.actions}</th>
            </tr>
          </thead>
          <tbody>
            {blocks.blocks.map((block) => (
              <tr key={block.id} data-testid={`research-reading-block-${block.domain}`}>
                <td dir="ltr">{block.domain}</td>
                <td>{block.reason}</td>
                <td dir="ltr">{block.reference ?? ''}</td>
                <td>{new Date(block.createdAt).toLocaleDateString()}</td>
                <td>
                  <Button variant="ghost" size="sm" onClick={() => void blocks.remove(block)}>
                    {words.remove}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
