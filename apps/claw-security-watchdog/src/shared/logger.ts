import pino from 'pino';

/**
 * The one place this service imports `pino` directly (rules/13: every third-party library is
 * wrapped). Every other module imports `logger` from here instead.
 *
 * Redaction follows rules/19: this service reads raw log lines, connection strings and request
 * bodies from across the production host, any of which can carry a credential, so paths that
 * commonly hold a secret are censored before a log line is ever written.
 */
export const logger = pino({
  name: 'claw-security-watchdog',
  level: process.env['WATCHDOG_LOG_LEVEL'] ?? 'info',
  redact: {
    paths: [
      'password',
      '*.password',
      '*.token',
      '*.secret',
      '*.apiKey',
      '*.authorization',
      '*.mongoUri',
      '*.connectionString',
      'req.headers.authorization',
      'rawEvidence.password',
      'rawEvidence.token',
      'rawEvidence.secret',
    ],
    censor: '[REDACTED]',
  },
});
