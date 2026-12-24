// Scores predictions against cases. False file creation (a file where none
// was expected) is counted on its own, never folded into accuracy.
import { ACTIONS, FILE_ACTIONS, expectsFile } from './schema.mjs';

/** A prediction may say only "some file" or "no file" when it cannot name the action. */
export const GENERIC_ACTIONS = ['file', 'no_file'];
const PREDICTABLE = new Set([...ACTIONS, ...GENERIC_ACTIONS]);
const SHORT_WORDS = 4;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

export function isShortRequest(request) {
  return [...segmenter.segment(request)].filter((part) => part.isWordLike).length <= SHORT_WORDS;
}

/** Null when usable; otherwise what is wrong. An unusable answer is a failure, never a pass. */
export function predictionProblem(prediction) {
  if (prediction === null || typeof prediction !== 'object') return 'no prediction';
  return PREDICTABLE.has(prediction.action) ? null : 'unknown action';
}

const saysFile = (action) => action === 'file' || FILE_ACTIONS.has(action);
const tally = () => ({ ok: 0, total: 0 });
const count = (bucket, ok) => {
  bucket.total += 1;
  if (ok) bucket.ok += 1;
};

const sameFormats = (a, b) => [...a].sort().join() === [...b].sort().join();

function emptySlice() {
  return {
    cases: 0,
    falseIntent: [],
    falseFiles: [],
    missed: [],
    decision: tally(),
    action: tally(),
    format: tally(),
    error: tally(),
  };
}

function scoreOne(slice, row, prediction) {
  slice.cases += 1;
  const { action } = prediction;
  // The turn itself must not start file work.
  const noWork = !FILE_ACTIONS.has(row.expectedAction);
  const falseIntent = noWork && saysFile(action);
  if (falseIntent) slice.falseIntent.push(row.id);
  // An end-to-end answer that delivered a file where none may exist.
  if (prediction.fileCreated === true && !expectsFile(row)) slice.falseFiles.push(row.id);
  if (expectsFile(row)) {
    if (!saysFile(action) || prediction.fileCreated === false) slice.missed.push(row.id);
  }
  count(slice.decision, saysFile(action) === !noWork);
  if (!GENERIC_ACTIONS.includes(action)) count(slice.action, action === row.expectedAction);
  const wanted = row.outputFormats.filter((format) => format !== 'same');
  if (!noWork && wanted.length > 0 && Array.isArray(prediction.outputFormats)) {
    count(slice.format, sameFormats(wanted, prediction.outputFormats));
  }
  if (row.expectedError !== null && prediction.errorCode !== undefined) {
    count(slice.error, prediction.errorCode === row.expectedError);
  }
}

/** `predictions` is a Map of case id to prediction. */
export function scoreCases(rows, predictions) {
  const report = {
    total: emptySlice(),
    short: emptySlice(),
    byExpectedAction: {},
    byLanguage: {},
    unscored: [],
  };
  for (const row of rows) {
    const prediction = predictions.get(row.id);
    if (predictionProblem(prediction) !== null) {
      report.unscored.push(row.id);
      continue;
    }
    const language = row.lang.split('-')[0];
    const slices = [
      report.total,
      (report.byExpectedAction[row.expectedAction] ??= emptySlice()),
      (report.byLanguage[language] ??= emptySlice()),
      ...(isShortRequest(row.request) ? [report.short] : []),
    ];
    for (const slice of slices) scoreOne(slice, row, prediction);
  }
  return report;
}

/**
 * Release bar: no file started or delivered on an answer_only row, none
 * delivered anywhere it may not exist, and every case answered.
 */
export function gateFailures(report) {
  const failures = [];
  const answerOnly = report.byExpectedAction.answer_only;
  if (answerOnly !== undefined && answerOnly.falseIntent.length > 0) {
    failures.push(`${answerOnly.falseIntent.length} answer_only cases started file work`);
  }
  if (report.total.falseFiles.length > 0) {
    failures.push(`${report.total.falseFiles.length} files delivered where none may exist`);
  }
  if (report.unscored.length > 0) failures.push(`${report.unscored.length} cases not answered`);
  if (report.total.cases === 0) failures.push('no case was scored');
  return failures;
}

const ratio = ({ ok, total }) =>
  total === 0 ? 'n/a' : `${((100 * ok) / total).toFixed(1)}% (${ok}/${total})`;

const line = (name, slice) =>
  `${name.padEnd(12)} cases ${String(slice.cases).padStart(4)} | false-intent ${String(slice.falseIntent.length).padStart(3)} | false-file ${String(slice.falseFiles.length).padStart(3)} | missed ${String(slice.missed.length).padStart(3)} | file/no-file ${ratio(slice.decision)}`;

export function formatReport(report, { listLimit = 10 } = {}) {
  const { total } = report;
  const listed = (ids) =>
    `${ids.length}${ids.length > 0 ? `: ${ids.slice(0, listLimit).join(' ')}` : ''}${ids.length > listLimit ? ' ...' : ''}`;
  const block = (title, groups) => [
    '',
    title,
    ...Object.entries(groups)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, slice]) => line(name, slice)),
  ];
  return [
    'FALSE FILE CREATION',
    `  file work started on a no-file turn: ${listed(total.falseIntent)}`,
    `  file delivered where none may exist: ${listed(total.falseFiles)}`,
    '',
    line('all', total),
    line('short', report.short),
    `action  ${ratio(total.action)}`,
    `format  ${ratio(total.format)}`,
    `error   ${ratio(total.error)}`,
    `missed  ${listed(total.missed)}`,
    `not answered ${listed(report.unscored)}`,
    ...block('by expected action', report.byExpectedAction),
    ...block('by language', report.byLanguage),
  ].join('\n');
}
