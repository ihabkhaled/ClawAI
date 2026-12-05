import { describe, expect, it } from 'vitest';

import { assessCertExpiry, certExpirySeverity, daysUntil } from '../cert-expiry.js';

import type { CertExpiryCheck } from '../types.js';

describe('daysUntil', () => {
  it('counts whole days forward', () => {
    const from = new Date('2026-01-01T00:00:00Z');
    const to = new Date('2026-01-31T00:00:00Z');
    expect(daysUntil(to, from)).toBe(30);
  });

  it('is negative when the target date is in the past', () => {
    const from = new Date('2026-01-31T00:00:00Z');
    const to = new Date('2026-01-01T00:00:00Z');
    expect(daysUntil(to, from)).toBe(-30);
  });
});

describe('certExpirySeverity (30/14/3 day thresholds)', () => {
  it('reports nothing comfortably outside every warning band', () => {
    expect(certExpirySeverity(31)).toBeNull();
    expect(certExpirySeverity(90)).toBeNull();
  });

  it('is info at the 30-day threshold', () => {
    expect(certExpirySeverity(30)).toBe('info');
    expect(certExpirySeverity(15)).toBe('info');
  });

  it('is suspicious at the 14-day threshold', () => {
    expect(certExpirySeverity(14)).toBe('suspicious');
    expect(certExpirySeverity(4)).toBe('suspicious');
  });

  it('is suspicious at the 3-day threshold', () => {
    expect(certExpirySeverity(3)).toBe('suspicious');
    expect(certExpirySeverity(0)).toBe('suspicious');
  });

  it('is confirmed-threat once the certificate has already expired', () => {
    expect(certExpirySeverity(-1)).toBe('confirmed-threat');
    expect(certExpirySeverity(-365)).toBe('confirmed-threat');
  });
});

describe('assessCertExpiry', () => {
  const checkedAt = new Date('2026-01-01T00:00:00Z');

  it('returns null when the certificate is not close to expiring', () => {
    const check: CertExpiryCheck = {
      domain: 'example.com',
      expiresAt: new Date('2026-06-01T00:00:00Z'),
      checkedAt,
    };
    expect(assessCertExpiry(check)).toBeNull();
  });

  it('reports an expiring certificate with the right severity and day count', () => {
    const check: CertExpiryCheck = {
      domain: 'example.com',
      expiresAt: new Date('2026-01-11T00:00:00Z'),
      checkedAt,
    };
    const assessment = assessCertExpiry(check);
    expect(assessment).not.toBeNull();
    expect(assessment?.severity).toBe('suspicious');
    expect(assessment?.daysRemaining).toBe(10);
    expect(assessment?.summary).toContain('expires in 10 day(s)');
  });

  it('reports an already-expired certificate as confirmed-threat', () => {
    const check: CertExpiryCheck = {
      domain: 'example.com',
      expiresAt: new Date('2025-12-01T00:00:00Z'),
      checkedAt,
    };
    const assessment = assessCertExpiry(check);
    expect(assessment?.severity).toBe('confirmed-threat');
    expect(assessment?.summary).toContain('expired');
  });

  it('reports a fetch/handshake failure as suspicious even without an expiry date', () => {
    const check: CertExpiryCheck = {
      domain: 'example.com',
      expiresAt: null,
      checkedAt,
      error: 'ECONNREFUSED',
    };
    const assessment = assessCertExpiry(check);
    expect(assessment?.severity).toBe('suspicious');
    expect(assessment?.summary).toContain('ECONNREFUSED');
  });
});
