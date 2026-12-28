import {
  PG_STATEMENT_HEAD_PATTERN,
  SQL_IDENTIFIER_PATTERN,
  SQL_MAX_TABLES,
  SQL_NON_TABLE_WORDS,
  SQL_SKIPPED_WORDS,
  SQL_TABLE_KEYWORDS,
  SQL_TOKEN_PATTERN,
  SQL_VERBS,
} from '../constants/log-window-fields.constants';
import type { LogStatementShape } from '../types/log-window.types';

/** The tokens up to the first thing whose quoting cannot be told for sure. */
function tokenize(sql: string): string[] {
  // The sticky flag ends the matches at the first thing no token fits.
  return Array.from(sql.matchAll(SQL_TOKEN_PATTERN), ([token]) => token).filter(
    (token) => token.trim() !== '',
  );
}

function identifier(token: string | undefined): string | undefined {
  return SQL_IDENTIFIER_PATTERN.exec(token ?? '')?.[1];
}

/** `table` or `schema.table` starting at `from`, past `ONLY` and `IF NOT EXISTS`. */
function tableAt(tokens: string[], from: number): string | undefined {
  let index = from;
  while (SQL_SKIPPED_WORDS.has(tokens.at(index)?.toLowerCase() ?? '')) index += 1;
  const first = identifier(tokens.at(index));
  if (first === undefined || SQL_NON_TABLE_WORDS.has(first.toLowerCase())) {
    return undefined;
  }
  const second = tokens.at(index + 1) === '.' ? identifier(tokens.at(index + 2)) : undefined;
  return second === undefined ? first : `${first}.${second}`;
}

/** Verb and table names of a logged statement; never a value. */
export function toStatementShape(message: string): LogStatementShape | undefined {
  const head = PG_STATEMENT_HEAD_PATTERN.exec(message);
  if (head === null) {
    return undefined;
  }
  const tokens = tokenize(message.slice(head[0].length));
  const verb = tokens[0]?.toUpperCase() ?? '';
  if (!SQL_VERBS.has(verb)) {
    return undefined;
  }
  const tables = tokens.flatMap((token, index) => {
    const table = SQL_TABLE_KEYWORDS.has(token.toLowerCase())
      ? tableAt(tokens, index + 1)
      : undefined;
    return table === undefined ? [] : [table];
  });
  return { verb, tables: [...new Set(tables)].slice(0, SQL_MAX_TABLES) };
}
