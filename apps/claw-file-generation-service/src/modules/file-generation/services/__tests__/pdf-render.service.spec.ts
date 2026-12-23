import { UnprocessableEntityException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { convertToPdf } from '../../adapters/pdf.adapter';
import { PdfRenderService } from '../pdf-render.service';

vi.mock('../../adapters/pdf.adapter', () => ({ convertToPdf: vi.fn() }));

describe('PdfRenderService', () => {
  beforeEach(() => {
    vi.mocked(convertToPdf).mockReset();
  });

  it('returns the rendered PDF bytes for Markdown', async () => {
    const bytes = Buffer.from('%PDF-1.7');
    vi.mocked(convertToPdf).mockResolvedValue(bytes);
    const settings = { get: () => false };

    const result = await new PdfRenderService(settings as never).render(
      '# Live history',
      'History',
    );

    expect(result).toBe(bytes);
    expect(convertToPdf).toHaveBeenCalledWith(
      '# Live history',
      'History',
      // The admin's values, never the seeded ones.
      expect.objectContaining({ refuseTruncatedEnabled: false }),
    );
  });

  it('maps a renderer failure to 422 without echoing the content', async () => {
    vi.mocked(convertToPdf).mockRejectedValue(new Error('CONVERSION_FAILED:render'));

    await expect(new PdfRenderService().render('secret transcript', null)).rejects.toThrow(
      new UnprocessableEntityException('PDF_RENDER_FAILED'),
    );
  });
});
