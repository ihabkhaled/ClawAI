import { Injectable } from '@nestjs/common';

import {
  elementBlocks,
  removeBlocks,
  stripTags,
} from '../../../common/utilities/html-scan.utility';
import {
  SCRAPE_ASIDE_OPENER_RE,
  SCRAPE_DOCS_MAX_HEADINGS,
  SCRAPE_HEADING_CLOSERS,
  SCRAPE_HEADING_OPENER_RE,
  SCRAPE_NAV_FOOTER_CLOSERS,
  SCRAPE_NAV_FOOTER_OPENER_RE,
  SCRAPE_SCRIPT_STYLE_CLOSERS,
  SCRAPE_SCRIPT_STYLE_OPENER_RE,
  SCRAPE_TEXT_MAX_CHARS,
  SCRAPE_WS_RE,
} from '../constants/scrape-patterns.constants';
import { ExtractionProfile } from '../enums/extraction-profile.enum';
import { decodeEntitiesAndStrip } from '../utilities/scrape-text.utility';
import type { ScrapeAdapter } from './scrape-adapter.interface';
import type { ScrapeInput, ScrapeOutput } from '../types/scrape.types';

@Injectable()
export class DocsExtractor implements ScrapeAdapter {
  readonly profileName = 'docs';

  extract(input: ScrapeInput): ScrapeOutput {
    const warnings: string[] = [];
    const scriptless = removeBlocks(
      input.html,
      SCRAPE_SCRIPT_STYLE_OPENER_RE,
      SCRAPE_SCRIPT_STYLE_CLOSERS,
      ' ',
    );
    const denoised = removeBlocks(
      removeBlocks(scriptless, SCRAPE_NAV_FOOTER_OPENER_RE, SCRAPE_NAV_FOOTER_CLOSERS, ' '),
      SCRAPE_ASIDE_OPENER_RE,
      SCRAPE_NAV_FOOTER_CLOSERS,
      ' ',
    );

    const outline = collectOutline(denoised);
    const text = stripTags(denoised, ' ').replaceAll(SCRAPE_WS_RE, ' ').trim();

    const truncated = text.length > SCRAPE_TEXT_MAX_CHARS;
    if (truncated) {
      warnings.push('text_truncated');
    }

    return {
      profile: ExtractionProfile.DOCS,
      title: outline[0]?.text ?? null,
      text: truncated ? text.slice(0, SCRAPE_TEXT_MAX_CHARS) : text,
      structured: { outline },
      warnings,
    };
  }
}

function collectOutline(html: string): Array<{ level: number; text: string }> {
  const out: Array<{ level: number; text: string }> = [];
  for (const block of elementBlocks(html, SCRAPE_HEADING_OPENER_RE, SCRAPE_HEADING_CLOSERS)) {
    if (out.length >= SCRAPE_DOCS_MAX_HEADINGS) {
      break;
    }
    const text = decodeEntitiesAndStrip(block.inner).trim();
    if (text.length > 0) {
      out.push({ level: Number.parseInt(block.name.slice(1), 10), text });
    }
  }
  return out;
}
