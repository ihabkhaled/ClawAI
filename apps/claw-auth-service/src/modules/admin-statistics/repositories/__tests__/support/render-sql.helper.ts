type SqlNode = {
  kind?: string;
  value?: unknown;
  parts?: readonly unknown[];
  buildAst?: () => SqlNode;
};

export type RenderedSql = { text: string; values: unknown[] };

/** A statement as PostgreSQL would receive it: nested fragments inlined, every bound value a `?`. */
export function renderSql(node: unknown, values: unknown[] = []): RenderedSql {
  if (typeof node === 'string') return { text: node, values };
  const sql = node as SqlNode | null;
  if (typeof sql?.buildAst === 'function') return renderSql(sql.buildAst(), values);
  if (sql?.kind === 'raw-expr') {
    const text = (sql.parts ?? []).map((part) => renderSql(part, values).text).join('');
    return { text, values };
  }
  values.push(sql?.kind === 'param-ref' ? sql.value : node);
  return { text: '?', values };
}

/** A recorded raw call: the template strings, then one argument per hole. */
export function renderCall(call: readonly unknown[] | undefined): RenderedSql {
  if (call === undefined) {
    throw new Error('no query recorded');
  }
  const [strings, ...holes] = call as [readonly string[], ...unknown[]];
  const values: unknown[] = [];
  // A hole holds a fragment (a part of the statement) or a value (a parameter).
  const text = strings.map((part, index) =>
    index === 0 ? part : `${renderHole(holes[index - 1], values)}${part}`,
  );
  return { text: text.join(''), values };
}

function renderHole(hole: unknown, values: unknown[]): string {
  if (typeof hole !== 'string') return renderSql(hole, values).text;
  values.push(hole);
  return '?';
}
