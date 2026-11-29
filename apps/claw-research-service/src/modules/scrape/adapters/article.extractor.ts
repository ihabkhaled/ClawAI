import { Injectable } from '@nestjs/common';

import {
  elementBlocks,
  removeBlocks,
  stripTags,
} from '../../../common/utilities/html-scan.utility';
import {
  SCRAPE_ARTICLE_MAX_PARAGRAPHS,
  SCRAPE_HEADING_CLOSERS,
  SCRAPE_HEADING_OPENER_RE,
  SCRAPE_NAV_FOOTER_CLOSERS,
  SCRAPE_NAV_FOOTER_OPENER_RE,
  SCRAPE_PARAGRAPH_CLOSERS,
  SCRAPE_PARAGRAPH_OPENER_RE,
  SCRAPE_SCRIPT_STYLE_CLOSERS,
  SCRAPE_SCRIPT_STYLE_OPENER_RE,
  SCRAPE_TEXT_MAX_CHARS,
  SCRAPE_TITLE_CLOSERS,
  SCRAPE_TITLE_OPENER_RE,
  SCRAPE_WS_RE,
} from '../constants/scrape-patterns.constants';
import { ExtractionProfile } from '../enums/extraction-profile.enum';
import { decodeEntitiesAndStrip } from '../utilities/scrape-text.utility';
import type { ScrapeAdapter } from './scrape-adapter.interface';
import type { ScrapeInput, ScrapeOutput } from '../types/scrape.types';

@Injectable()
export class ArticleExtractor implements ScrapeAdapter {
  readonly profileName = 'article';

  extract(input: ScrapeInput): ScrapeOutput {
    const warnings: string[] = [];
    const denoised = removeBlocks(
      removeBlocks(input.html, SCRAPE_SCRIPT_STYLE_OPENER_RE, SCRAPE_SCRIPT_STYLE_CLOSERS, ' '),
      SCRAPE_NAV_FOOTER_OPENER_RE,
      SCRAPE_NAV_FOOTER_CLOSERS,
      ' ',
    );

    const title = extractTitle(input.html);
    const headings = collectHeadings(denoised);
    const paragraphs = collectParagraphs(denoised);

    const body = paragraphs.join('\n\n');
    const truncated = body.length > SCRAPE_TEXT_MAX_CHARS;
    if (truncated) {
      warnings.push('text_truncated');
    }

    return {
      profile: ExtractionProfile.ARTICLE,
      title,
      text: truncated ? body.slice(0, SCRAPE_TEXT_MAX_CHARS) : body,
      structured: {
        headings,
        paragraphs: paragraphs.slice(0, SCRAPE_ARTICLE_MAX_PARAGRAPHS),
      },
      warnings,
    };
  }
}

function extractTitle(html: string): string | null {
  const raw = elementBlocks(html, SCRAPE_TITLE_OPENER_RE, SCRAPE_TITLE_CLOSERS, 1).at(0)?.inner;
  return raw === undefined ? null : decodeEntitiesAndStrip(raw).trim() || null;
}

function collectHeadings(html: string): Array<{ level: number; text: string }> {
  const out: Array<{ level: number; text: string }> = [];
  for (const block of elementBlocks(html, SCRAPE_HEADING_OPENER_RE, SCRAPE_HEADING_CLOSERS)) {
    const level = Number.parseInt(block.name.slice(1), 10);
    const text = decodeEntitiesAndStrip(block.inner).trim();
    if (text.length > 0) {
      out.push({ level, text });
    }
  }
  return out;
}

function collectParagraphs(html: string): string[] {
  const out: string[] = [];
  for (const block of elementBlocks(html, SCRAPE_PARAGRAPH_OPENER_RE, SCRAPE_PARAGRAPH_CLOSERS)) {
    const text = stripTags(decodeEntitiesAndStrip(block.inner), ' ')
      .replaceAll(SCRAPE_WS_RE, ' ')
      .trim();
    if (text.length > 0) {
      out.push(text);
    }
  }
  return out;
}
