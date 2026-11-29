import { Injectable } from '@nestjs/common';

import { removeBlocks, stripTags } from '../../../common/utilities/html-scan.utility';
import {
  SCRAPE_SCRIPT_STYLE_CLOSERS,
  SCRAPE_SCRIPT_STYLE_OPENER_RE,
  SCRAPE_TEXT_MAX_CHARS,
  SCRAPE_WS_RE,
} from '../constants/scrape-patterns.constants';
import { ExtractionProfile } from '../enums/extraction-profile.enum';
import type { ScrapeAdapter } from './scrape-adapter.interface';
import type { ScrapeInput, ScrapeOutput } from '../types/scrape.types';

/**
 * Fallback profile: strip scripts/tags and collapse whitespace.
 * Produces plain text with no structured output. Useful as a safe
 * default when the user hasn't picked a specific profile.
 */
@Injectable()
export class GenericHtmlExtractor implements ScrapeAdapter {
  readonly profileName = 'generic-html';

  extract(input: ScrapeInput): ScrapeOutput {
    const warnings: string[] = [];
    const scriptless = removeBlocks(
      input.html,
      SCRAPE_SCRIPT_STYLE_OPENER_RE,
      SCRAPE_SCRIPT_STYLE_CLOSERS,
      ' ',
    );
    const text = stripTags(scriptless, ' ').replaceAll(SCRAPE_WS_RE, ' ').trim();

    const truncated = text.length > SCRAPE_TEXT_MAX_CHARS;
    if (truncated) {
      warnings.push('text_truncated');
    }

    return {
      profile: ExtractionProfile.GENERIC_HTML,
      title: null,
      text: truncated ? text.slice(0, SCRAPE_TEXT_MAX_CHARS) : text,
      structured: {},
      warnings,
    };
  }
}
