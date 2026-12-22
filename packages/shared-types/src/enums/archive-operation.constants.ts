// The archive operation chat-service asks of file-service (ADR-312).

// invariant(security): a bound on the request, so no caller can turn one call into a guessing loop.
export const ARCHIVE_OPERATION_MAX_PASSWORDS = 10;
