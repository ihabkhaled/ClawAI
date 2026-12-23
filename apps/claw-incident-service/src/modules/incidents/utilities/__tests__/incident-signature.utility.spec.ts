import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';

import {
  buildBatchSigningText,
  buildRegisterSigningText,
  buildRotateSigningText,
  isEd25519PublicKey,
  sha256Hex,
  verifyIncidentSignature,
} from '../incident-signature.utility';

function createKey(): { publicKey: string; privateKey: KeyObject } {
  const pair = generateKeyPairSync('ed25519');
  return {
    publicKey: String(pair.publicKey.export({ format: 'jwk' }).x),
    privateKey: pair.privateKey,
  };
}

const batch = {
  method: 'POST',
  path: '/api/v1/incidents/events',
  bodySha256: sha256Hex('{}'),
  timestamp: '1700000000',
  nonce: 'a'.repeat(22),
  installationId: '6f1c1d0e-0000-4000-8000-000000000001',
  keyId: 'k'.repeat(25),
};

describe('incident signing texts', () => {
  // Pinned: the extension builds the same bytes. A change here is a new contract version.
  it('builds the exact batch text', () => {
    expect(buildBatchSigningText(batch)).toBe(
      [
        'clawai-incident-batch-v1',
        'POST',
        '/api/v1/incidents/events',
        '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
        '1700000000',
        'aaaaaaaaaaaaaaaaaaaaaa',
        '6f1c1d0e-0000-4000-8000-000000000001',
        'kkkkkkkkkkkkkkkkkkkkkkkkk',
      ].join('\n'),
    );
  });

  it('builds the exact register and rotate texts', () => {
    expect(buildRegisterSigningText({ challenge: 'c', installationId: 'i', publicKey: 'p' })).toBe(
      'clawai-incident-register-v1\nc\ni\np',
    );
    expect(buildRotateSigningText({ challenge: 'c', keyId: 'k', newPublicKey: 'n' })).toBe(
      'clawai-incident-rotate-v1\nc\nk\nn',
    );
  });
});

describe('verifyIncidentSignature', () => {
  const key = createKey();
  const text = buildBatchSigningText(batch);
  const signature = sign(null, Buffer.from(text, 'utf8'), key.privateKey).toString('base64url');

  it('accepts the signature of the right key', () => {
    expect(verifyIncidentSignature(key.publicKey, text, signature)).toBe(true);
  });

  it.each([
    ['method', 'PUT'],
    ['path', '/api/v1/incidents/events?x=1'],
    ['bodySha256', sha256Hex('{ }')],
    ['timestamp', '1700000001'],
    ['nonce', 'b'.repeat(22)],
    ['installationId', '6f1c1d0e-0000-4000-8000-000000000002'],
    ['keyId', 'j'.repeat(25)],
  ])('refuses when %s changed', (field, value) => {
    const changed = buildBatchSigningText({ ...batch, [field]: value });

    expect(verifyIncidentSignature(key.publicKey, changed, signature)).toBe(false);
  });

  it('refuses the signature of another key', () => {
    expect(verifyIncidentSignature(createKey().publicKey, text, signature)).toBe(false);
  });

  // ADV-016.
  it.each([
    ['empty', ''],
    ['truncated', 'A'.repeat(85)],
    ['too long', 'A'.repeat(87)],
    ['not base64url', '!'.repeat(86)],
    ['well formed but wrong', 'A'.repeat(86)],
  ])('answers false for a signature that is %s, and never throws', (_name, value) => {
    expect(verifyIncidentSignature(key.publicKey, text, value)).toBe(false);
  });

  it('answers false for a malformed public key', () => {
    expect(verifyIncidentSignature('not-a-key', text, signature)).toBe(false);
  });
});

describe('isEd25519PublicKey', () => {
  it('accepts 32 bytes and refuses a second spelling of the same bytes', () => {
    const bytes = Buffer.alloc(32, 1);
    const canonical = bytes.toString('base64url');
    // The last character carries two unused bits: `F` decodes to the same bytes as the canonical `E`.
    const alias = `${canonical.slice(0, -1)}F`;

    expect(isEd25519PublicKey(canonical)).toBe(true);
    expect(Buffer.from(alias, 'base64url').equals(bytes)).toBe(true);
    expect(isEd25519PublicKey(alias)).toBe(false);
  });

  it.each(['', 'a', 'A'.repeat(44), `${'A'.repeat(42)}=`])('refuses %j', (value) => {
    expect(isEd25519PublicKey(value)).toBe(false);
  });
});
