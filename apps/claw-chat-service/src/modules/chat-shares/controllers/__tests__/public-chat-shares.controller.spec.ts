// Track F2 (2026-12-03), audit finding G4: the anonymous share route serves a stored image on the app's origin.
// Driven over HTTP through the REAL controller, validation pipe and service; only the repository and the byte
// source are fakes. Whatever type a stored row carries (rows made before the file-service allow-list may name an
// SVG), the response must be a raster image shown inline or an opaque attachment, sandboxed and never sniffed.

import { type AddressInfo } from 'node:net';
import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ShareAssetAdapter } from '../../adapters/share-asset.adapter';
import { ShareOwnerClient } from '../../clients/share-owner.client';
import { ChatSharesRepository } from '../../repositories/chat-shares.repository';
import { ChatShareMapperService } from '../../services/chat-share-mapper.service';
import { PublicChatShareService } from '../../services/public-chat-share.service';
import { PublicChatSharesController } from '../public-chat-shares.controller';

const SHARE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const ASSET_ID = '2f1c3a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b';
const BYTES = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');

const repository = {
  findPublicAsset: vi.fn(),
  findPublicByShareId: vi.fn(),
  listIndexable: vi.fn(),
};
const owners = { blockedAmong: vi.fn() };
const adapter = {
  streamCopyTo: vi.fn(async (_id: string, sink: { end: (chunk: Buffer) => void }) => {
    sink.end(BYTES);
    return true;
  }),
};

let app: NestExpressApplication;
let baseUrl = '';

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [PublicChatSharesController],
    providers: [
      PublicChatShareService,
      { provide: ChatSharesRepository, useValue: repository },
      { provide: ChatShareMapperService, useValue: {} },
      { provide: ShareAssetAdapter, useValue: adapter },
      { provide: ShareOwnerClient, useValue: owners },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${String((app.getHttpServer() as { address: () => AddressInfo }).address().port)}/api/v1`;
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  vi.clearAllMocks();
  owners.blockedAmong.mockResolvedValue(new Set());
});

const fetchAsset = (mimeType: string | null) => {
  repository.findPublicAsset.mockResolvedValue(
    mimeType === null ? null : { mimeType, storedFileId: 'stored-1', ownerUserId: 'owner-1' },
  );
  return fetch(`${baseUrl}/public/chat-shares/${SHARE_ID}/assets/${ASSET_ID}`);
};

const SANDBOX = "default-src 'none'; sandbox";

describe('GET /public/chat-shares/:id/assets/:assetId', () => {
  it.each(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])(
    'shows a stored %s inline, sandboxed and never sniffed',
    async (mimeType) => {
      const response = await fetchAsset(mimeType);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(mimeType);
      expect(response.headers.get('content-disposition')).toBe('inline');
      expect(response.headers.get('content-security-policy')).toBe(SANDBOX);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    },
  );

  it.each([
    'image/svg+xml',
    'image/SVG+XML',
    'text/html',
    'application/xhtml+xml',
    'image/x-icon',
    'image/png; charset=utf-8',
    'application/pdf',
    '',
  ])('serves a stored "%s" as an opaque attachment, never as that type', async (mimeType) => {
    const response = await fetchAsset(mimeType);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('content-disposition')).toBe('attachment');
    expect(response.headers.get('content-security-policy')).toBe(SANDBOX);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    // The bytes are still the stored bytes; only the way a browser may treat them changed.
    expect(Buffer.from(await response.arrayBuffer()).equals(BYTES)).toBe(true);
  });

  it('keeps no-store and noindex on every asset response', async () => {
    const response = await fetchAsset('image/png');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('is a 404 for the page and the image of a blocked owner', async () => {
    owners.blockedAmong.mockResolvedValue(new Set(['owner-1']));
    repository.findPublicByShareId.mockResolvedValue({ ownerUserId: 'owner-1' });
    expect((await fetchAsset('image/png')).status).toBe(404);
    expect((await fetch(`${baseUrl}/public/chat-shares/${SHARE_ID}`)).status).toBe(404);
    expect(adapter.streamCopyTo).not.toHaveBeenCalled();
  });

  it('is a 503, never a page, when the owner cannot be checked', async () => {
    owners.blockedAmong.mockRejectedValue(new ServiceUnavailableException());
    expect((await fetchAsset('image/png')).status).toBe(503);
    expect(adapter.streamCopyTo).not.toHaveBeenCalled();
  });

  it('is the same bare 404 for a share or asset that is not live', async () => {
    const response = await fetchAsset(null);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-security-policy')).toBeNull();
    expect(adapter.streamCopyTo).not.toHaveBeenCalled();
  });
});
