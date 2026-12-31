import { deepPlannerSettings } from '../../modules/tunable-settings/settings/deep-planner.settings';

/** Express's own default, and right for every route not listed below (TD-032). */
export const JSON_BODY_LIMIT = '100kb';

/**
 * The two internal routes whose DTO can pass 100 kB: a research run (60 excluded URLs of 2,048
 * characters beside an 8,000 character intent) and a citation check (50 URLs of 2,048 with quotes of
 * 600). The user routes send neither list.
 */
export const INTERNAL_BODY_ROUTE =
  /^\/api\/v1\/internal\/research\/(?:runs|citations\/verify)\/?$/i;
export const INTERNAL_BODY_LIMIT = '256kb';

/**
 * A report is limited in characters (`research.deepHandover.reportMaxChars`) and a body in bytes. In JSON a character
 * takes at most 3 bytes of UTF-8 (Thai, Chinese, Japanese, Hindi); Latin takes 1 and a line break 2.
 */
// invariant(wire): the widest a text character gets in a UTF-8 JSON body.
export const JSON_BYTES_PER_CHAR = 3;
// invariant(wire): the other fields around the report (ids, model, counts) and the JSON punctuation.
export const REPORT_ENVELOPE_BYTES = 65_536;

/**
 * chat-service handing over the written report (service token only, never through nginx). Sized for the longest
 * report the setting can EVER allow, so raising the setting never loses a paid report.
 */
export const REPORT_WRITEBACK_BODY_ROUTE =
  /^\/api\/v1\/internal\/research\/deep\/jobs\/[A-Za-z0-9_-]{1,64}\/report\/?$/i;
export const REPORT_WRITEBACK_BODY_LIMIT =
  Number(deepPlannerSettings.reportMaxChars.max) * JSON_BYTES_PER_CHAR + REPORT_ENVELOPE_BYTES;

/**
 * The owner saving an edited report: the one user route whose body is a long document. It is read before the guards,
 * so it is sized for the DEFAULT longest report only, not for everything the setting could be raised to.
 */
export const REPORT_EDIT_BODY_ROUTE =
  /^\/api\/v1\/research\/deep\/jobs\/[A-Za-z0-9_-]{1,64}\/report\/?$/i;
export const REPORT_EDIT_BODY_LIMIT =
  deepPlannerSettings.reportMaxChars.default * JSON_BYTES_PER_CHAR + REPORT_ENVELOPE_BYTES;

export const SERVICE_AUTHORIZATION_PREFIX = 'Service ';
