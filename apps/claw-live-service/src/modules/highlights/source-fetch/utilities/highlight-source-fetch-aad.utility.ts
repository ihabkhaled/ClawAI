import { HIGHLIGHT_SOURCE_FETCH_CONFIG_ID } from '../constants/highlight-source-fetch.constants';
import {
  HIGHLIGHT_SOURCE_FETCH_AAD_COLUMN,
  HIGHLIGHT_SOURCE_FETCH_AAD_TABLE,
} from '../constants/highlight-source-fetch-config.constants';

/** The additional authenticated data of the sealed API token: bound to the one settings row. */
export function highlightSourceFetchTokenAad(): string {
  return `${HIGHLIGHT_SOURCE_FETCH_AAD_TABLE}:${HIGHLIGHT_SOURCE_FETCH_CONFIG_ID}:${HIGHLIGHT_SOURCE_FETCH_AAD_COLUMN}`;
}
