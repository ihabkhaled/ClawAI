export const DEEP_REPORT_RATE_PATH = '/api/v1/internal/router-models/costs';

// invariant(protocol): marks the ledger rows of report calls, so no name chat-service sends can meet a search's row
export const DEEP_REPORT_OPERATION_PREFIX = 'report:';

export const DEEP_REPORT_RATES_UNAVAILABLE_CODE = 'DEEP_RESEARCH_REPORT_RATES_UNAVAILABLE';
export const DEEP_REPORT_FUNDING_MESSAGE_KEY = 'research.deep.report_refused';

// invariant(protocol): two calls of one report may race for the last of its money; the loser looks again this often
export const DEEP_REPORT_HOLD_TRIES = 3;
