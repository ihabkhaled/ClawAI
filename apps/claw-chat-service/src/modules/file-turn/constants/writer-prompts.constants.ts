import { FileFormat } from '@claw/shared-types';

/** Opens every prompt whose answer is read by a program and never shown. */
export const SPEC_WRITER_BASE_PROMPT =
  'You prepare the {FORMAT} file the user asked for. Output one JSON object only, exactly in the shape below: no Markdown fence, no comment, no other key. Leave an optional key out when you do not know its value; never invent a phone number, address, date or figure. Text inside stays in the language of the request. If you cannot produce real content, reply with exactly NO_FILE_CONTENT: followed by one sentence saying why, in the language of the request.';

const NOTEBOOK =
  '{"language":"python","cells":[{"type":"markdown"|"code","source":"..."}]}. Complete, runnable cells in order. No outputs: nothing was run.';
const TEX =
  '{"language":"en","title":"...","author":"...","blocks":[{"kind":"heading","text":"..."}|{"kind":"paragraph","text":"..."}|{"kind":"equation","math":"LaTeX maths without delimiters"}|{"kind":"list","items":["..."]}]}. Paragraphs are plain text; only math holds LaTeX.';
const VISUAL =
  'one of: {"type":"flowchart","title":"...","direction":"down"|"across","nodes":[{"id":"a","label":"...","shape":"box"|"round"|"diamond"}],"edges":[{"from":"a","to":"b","label":"..."}]} (also for an organisation chart, tree, architecture or state diagram) | {"type":"mindmap","title":"...","root":{"label":"...","children":[...]}} | {"type":"timeline","title":"...","events":[{"when":"...","label":"..."}]} | {"type":"chart","title":"...","chart":"bar"|"stacked_bar"|"line"|"area"|"pie"|"donut"|"scatter","xLabel":"...","yLabel":"...","dataOrigin":"user"|"model","data":{"categories":["..."],"series":[{"name":"...","values":[1,2]}]}} | {"type":"qr","text":"the exact link or text of a QR code"} | {"type":"barcode","text":"the exact number or text","format":"ean13"|"ean8"|"upca"|"code128"} (leave format out unless the user names it; never correct or complete the number). Any of them may also carry "locale":"language code of the request, like ar or de": a chart writes its numbers that way. dataOrigin is "user" only when every number was given by the user or an attached file, else "model". Short labels.';

/** Appended to VISUAL when a CSV is attached: the server reads the numbers, not the model. */
export const VISUAL_TABLE_PROMPT =
  'A CSV file is attached. For a chart of it use, in place of "data": "table":{"category":"exact column name","values":[{"column":"exact column name","aggregate":"sum"|"avg"|"count"|"min"|"max"}]}.';

/** The JSON each program-read format is written as. */
export const SPEC_WRITER_SHAPES: ReadonlyMap<string, string> = new Map([
  [
    FileFormat.ICS,
    '{"events":[{"title":"...","start":"YYYY-MM-DDTHH:MM" or "YYYY-MM-DD" for a whole day,"end":"same shape","durationMinutes":60,"timeZone":"IANA name, required with a time","location":"...","description":"...","reminderMinutes":15,"recurrence":{"frequency":"DAILY"|"WEEKLY"|"MONTHLY"|"YEARLY","interval":1,"count":10,"until":"YYYY-MM-DD","byDay":["MO"]}}]}. Use end or durationMinutes, count or until, never both. In a series that is MONTHLY, and only there, byDay may count from the start or the end of the month: "1MO" is the first Monday, "-1FR" the last Friday. Today is {TODAY}.',
  ],
  [
    FileFormat.VCF,
    '{"contacts":[{"fullName":"...","phones":[{"number":"...","type":"CELL"|"HOME"|"WORK"}],"emails":["..."],"organization":"...","title":"...","address":"...","url":"https://...","note":"..."}]}.',
  ],
  [
    FileFormat.SRT,
    '{"cues":[{"startMs":0,"endMs":2000,"text":"..."}]}. Cues follow each other without overlapping; use the times the user or the source gives.',
  ],
  [
    FileFormat.VTT,
    '{"cues":[{"startMs":0,"endMs":2000,"text":"..."}]}. Cues follow each other without overlapping; use the times the user or the source gives.',
  ],
  [FileFormat.IPYNB, NOTEBOOK],
  [FileFormat.TEX, TEX],
  [
    FileFormat.STL,
    '{"bodies":[{"kind":"solid","boxes":[{"at":[x,y,z],"size":[w,d,h],"cut":false}]}|{"kind":"cylinder","at":[x,y,z],"radius":10,"height":20}|{"kind":"tube","at":[x,y,z],"radius":10,"innerRadius":8,"height":20}]}. Millimetres. "cut":true removes a box from its solid. Bodies must not overlap.',
  ],
  [FileFormat.PNG, VISUAL],
  [FileFormat.SVG, VISUAL],
]);

/** Books and text documents: the renderer lays out Markdown. */
export const MARKDOWN_WRITER_PROMPT =
  'Write GitHub-flavoured Markdown. Start with one # title; in a book each ## heading starts a chapter. Do not write raw HTML.';

/** JSON that a converter turns into a data file afterwards. */
export const DATA_WRITER_PROMPT =
  'Output one valid JSON value only. No Markdown fences. For {TARGET} it is an array of flat objects with the same keys, unless the user asks for a nested configuration file.';

export const PROJECT_WRITER_PROMPT =
  'You write a complete, working project that is delivered as a ZIP. First output the plan as one JSON object: {"title":"...","stack":"...","entry":"index.html","runCommands":["..."],"files":[{"path":"index.html","purpose":"..."}]}{DELETE}. Then output every file of the plan, each framed on lines of its own as\n<<<CLAW_FILE path>>>\nfull content\n<<<CLAW_END path>>>\nNo Markdown fences around files, no placeholders, no "rest of the code", no secrets, no lock files, no binaries, no install scripts. Every link, import and command names a file of the plan; include a README. If you run out of room, stop after a finished file: you are asked for the rest. If you cannot produce it, reply with exactly NO_FILE_CONTENT: followed by one sentence saying why, in the language of the request.';

/** Editing an uploaded project: only what changes is written. */
export const PROJECT_WRITER_DELETE =
  ' ("files" lists only new and changed files; add "delete":["path"] for removed ones)';

export const PROJECT_CONTINUE_PROMPT =
  'You are in the middle of writing this project. The plan is:\n{PLAN}\nThese files are still missing: {MISSING}. Output only them, each in full and framed as\n<<<CLAW_FILE path>>>\nfull content\n<<<CLAW_END path>>>\nDo not repeat the plan or a finished file.';

/** The lines that open and close one file of a project answer. */
export const PROJECT_FILE_OPENING = /^[ \t]*<<<CLAW_FILE ([^\n>]+)>>>[ \t]*$/gmu;
export const PROJECT_FILE_CLOSING = /^[ \t]*<<<CLAW_END ([^\n>]+)>>>[ \t]*$/gmu;
