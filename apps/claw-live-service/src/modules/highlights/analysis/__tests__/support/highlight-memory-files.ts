// The files of a job held in memory: specs never touch the disk.
import { HighlightAnalysisFilesAdapter } from '../../adapters/highlight-analysis-files.adapter';

export class HighlightMemoryFiles extends HighlightAnalysisFilesAdapter {
  readonly stored = new Map<string, Buffer>();

  override readBounded(path: string, maxBytes: number): Promise<Buffer | null> {
    const file = this.stored.get(path);
    return Promise.resolve(file === undefined || file.length > maxBytes ? null : file);
  }

  override remove(path: string): Promise<void> {
    this.stored.delete(path);
    return Promise.resolve();
  }
}
