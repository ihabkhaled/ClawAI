import { vendorRefusalKind } from '../utilities/vendor-refusal-kind.utility';
import { refusalOf } from '../utilities/vendor-refusal-detail.utility';

describe('the kind of refusal a vendor named', () => {
  it('reads error.type, error.code or code, and only a short plain name', () => {
    expect(vendorRefusalKind('{"error":{"type":"max-total-charge-usd-below-minimum"}}')).toBe(
      'max-total-charge-usd-below-minimum',
    );
    expect(vendorRefusalKind('{"error":{"code":"QUOTA_LIMITED"}}')).toBe('QUOTA_LIMITED');
    expect(vendorRefusalKind('{"success":false,"code":"not_found","message":"x"}')).toBe(
      'not_found',
    );
  });

  it('keeps nothing else: free text, long names, other shapes, no body', () => {
    expect(vendorRefusalKind('{"error":{"type":"has spaces and secret"}}')).toBeNull();
    expect(vendorRefusalKind(`{"code":"${'a'.repeat(61)}"}`)).toBeNull();
    expect(vendorRefusalKind('{"error":"plain text"}')).toBeNull();
    expect(vendorRefusalKind('not json')).toBeNull();
    expect(vendorRefusalKind('[1]')).toBeNull();
    expect(vendorRefusalKind(null)).toBeNull();
  });

  it('reads the status and kind back from a fixed sentence', () => {
    expect(refusalOf('Actor provider failed: HTTP 400 (bad-kind)')).toEqual({
      status: 400,
      text: 'HTTP 400, bad-kind',
    });
    expect(refusalOf('Vendor read failed: HTTP 503')).toEqual({ status: 503, text: 'HTTP 503' });
    expect(refusalOf('Vendor read timed out')).toBeNull();
    expect(refusalOf(undefined)).toBeNull();
  });
});
