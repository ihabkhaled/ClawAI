/**
 * Reply shapes of the four free sources. COMMON_CRAWL_REPLY is a REAL reply recorded on 2026-12-17 from
 * https://index.commoncrawl.org/CC-MAIN-2026-47-index?url=example.com&output=json&limit=2 (one JSON object per line).
 * The others are written from each service's published documentation: on the same day GDELT answered HTTP 429 (plain
 * text) and the Wayback CDX answered HTTP 503 (an offline page) from this machine, and Marginalia's shared public key
 * answered HTTP 429 "QPM Limit Exceeded", so no live JSON of those three could be recorded.
 */
export const COMMON_CRAWL_REPLY =
  '{"urlkey": "com,example)/", "timestamp": "20261106154953", "url": "https://www.example.com/", "mime": "text/html", "mime-detected": "text/html", "status": "200", "digest": "7R2CIN6GF6Q6ESDIBYADLOX3YVMSGQR3", "length": "998", "offset": "690524623", "filename": "crawl-data/CC-MAIN-2026-47/segments/1793958566771.27/warc/CC-MAIN-20261106152147-20261106182147-00865.warc.gz", "languages": "eng", "recordid": "01a1b18d-5a21-7a13-9b6b-3a694fca4a09", "encoding": "UTF-8"}\n{"urlkey": "com,example)/", "timestamp": "20261106160855", "url": "http://example.com/", "mime": "text/html", "mime-detected": "text/html", "status": "200", "digest": "7R2CIN6GF6Q6ESDIBYADLOX3YVMSGQR3", "length": "991", "offset": "9369494", "filename": "crawl-data/CC-MAIN-2026-47/segments/1793958566771.27/warc/CC-MAIN-20261106152147-20261106182147-00699.warc.gz", "languages": "eng", "recordid": "01a1b19e-c762-723e-a16a-3603890e0200", "encoding": "UTF-8"}\n';

export const GDELT_REPLY_DOCUMENTED =
  '{\n  "articles": [\n    {\n      "url": "https://www.lemonde.fr/planete/article/2026/11/20/sommet-climat.html",\n      "url_mobile": "",\n      "title": "Sommet climat : un accord a minima",\n      "seendate": "20261120T093000Z",\n      "socialimage": "https://img.lemonde.fr/x.jpg",\n      "domain": "lemonde.fr",\n      "language": "French",\n      "sourcecountry": "France"\n    },\n    {\n      "url": "javascript:alert(1)",\n      "title": "bad",\n      "seendate": "20261120T093000Z",\n      "domain": "x",\n      "language": "French",\n      "sourcecountry": "France"\n    }\n  ]\n}';

export const MARGINALIA_REPLY_DOCUMENTED =
  '{\n  "query": "sourdough",\n  "license": "CC-BY-NC-SA 4.0",\n  "results": [\n    {\n      "url": "https://blog.example.org/bread/sourdough-notes.html",\n      "title": "Sourdough <b>notes</b>",\n      "description": "My starter &amp; flour log."\n    },\n    { "url": "http://127.0.0.1/admin", "title": "internal", "description": "x" }\n  ]\n}';

export const WAYBACK_REPLY_DOCUMENTED =
  '[\n  ["original", "timestamp"],\n  ["https://www.example.org/news/solar-power-2019", "20190315120000"],\n  ["https://www.example.org/news/solar-power-2019", "20190316120000"]\n]';
