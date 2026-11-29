/** One result as a DuckDuckGo HTML page writes it: the link's href, and the raw HTML of its title and snippet. */
export type DuckDuckGoResultParts = { url: string; title: string; snippet: string };

/** A result read at one link, and where the scan goes on from. */
export type DuckDuckGoMatch = { parts: DuckDuckGoResultParts; end: number };

/** After a result link's `>`: where its title ends and where its snippet sits. */
export type DuckDuckGoTail = {
  titleEnd: number;
  snippetStart: number;
  snippetEnd: number;
  end: number;
};

/** The first link end from which no title and snippet follow; every later one fails as well. */
export type DuckDuckGoScanMemo = { tailFailsFrom: number };
