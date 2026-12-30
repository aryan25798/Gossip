import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../src/config/env.js';
import { extractBearerToken } from '../src/middleware/auth.js';
import { escapeIlike } from '../src/repositories/users.repo.js';
import {
    sanitizeFilename,
    validateMagicBytes,
    validateUploadMetadata,
} from '../src/services/media.service.js';
import { BadRequestError } from '../src/plugins/errorHandler.js';

describe('Environment configuration parsing', () => {
    it('loads safe defaults in test environment without optional keys', () => {
        const cfg = parseEnv({ NODE_ENV: 'test' });
        assert.equal(cfg.nodeEnv, 'test');
        assert.equal(cfg.port, 5000);
        assert.equal(cfg.geminiConfigured, false);
        assert.equal(cfg.meteredConfigured, false);
        assert.equal(cfg.geminiModel, 'gemini-2.5-flash');
    });

    it('detects configured Gemini and Metered flags cleanly', () => {
        const cfg = parseEnv({
            NODE_ENV: 'development',
            GEMINI_API_KEY: 'sample-key-for-unit-test',
            METERED_DOMAIN: 'example.metered.live',
            METERED_API_KEY: 'sample-metered-key',
        });
        assert.equal(cfg.geminiConfigured, true);
        assert.equal(cfg.meteredConfigured, true);
    });

    it('fails fast in production when Supabase backend credentials are missing', () => {
        assert.throws(() => parseEnv({ NODE_ENV: 'production' }), /SUPABASE_SERVICE_ROLE_KEY/);
    });
});

describe('Auth token & PostgREST query helpers', () => {
    it('extracts Bearer tokens regardless of casing and rejects malformed headers', () => {
        assert.equal(extractBearerToken(undefined), null);
        assert.equal(extractBearerToken('Basic abc123'), null);
        assert.equal(extractBearerToken('Bearer   my.jwt.token  '), 'my.jwt.token');
        assert.equal(extractBearerToken('bearer header-token'), 'header-token');
    });

    it('escapes PostgREST ilike and filter metacharacters', () => {
        const escaped = escapeIlike('100%_admin,(drop)');
        assert.equal(escaped, '100\\%\\_admin\\,\\(drop\\)');
    });
});

describe('Media upload security validation', () => {
    it('strips path traversal sequences from filenames', () => {
        assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
        assert.equal(sanitizeFilename('..\\.\\photo name?.png'), 'photo_name_.png');
    });

    it('validates MIME types and extensions and rejects active XSS formats', () => {
        const ok = validateUploadMetadata({
            fileName: 'avatar.png',
            mimeType: 'image/png',
            fileSize: 1024,
            maxBytes: 50 * 1024 * 1024,
        });
        assert.equal(ok.safeName, 'avatar.png');
        assert.equal(ok.resolvedExt, '.png');

        assert.throws(
            () =>
                validateUploadMetadata({
                    fileName: 'payload.html',
                    mimeType: 'text/html',
                    fileSize: 120,
                    maxBytes: 1024 * 1024,
                }),
            (err: unknown) => err instanceof BadRequestError && err.code === 'UNSUPPORTED_MEDIA_TYPE'
        );

        assert.throws(
            () =>
                validateUploadMetadata({
                    fileName: 'spoof.png',
                    mimeType: 'text/plain',
                    fileSize: 100,
                    maxBytes: 1024 * 1024,
                }),
            (err: unknown) => err instanceof BadRequestError && err.code === 'MIME_EXTENSION_MISMATCH'
        );
    });

    it('verifies binary magic bytes for images and PDFs', () => {
        const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const fakePng = Buffer.from('<html>not a png</html>');
        const validPdf = Buffer.from('%PDF-1.7 test');

        assert.equal(validateMagicBytes(validPng, 'image/png'), true);
        assert.equal(validateMagicBytes(fakePng, 'image/png'), false);
        assert.equal(validateMagicBytes(validPdf, 'application/pdf'), true);
        assert.equal(validateMagicBytes(fakePng, 'application/pdf'), false);
    });

    it('normalizes parameterized audio MIME types while rejecting unsafe ones', () => {
        const webm = validateUploadMetadata({
            fileName: 'voice_note.webm',
            mimeType: 'audio/webm;codecs=opus',
            fileSize: 2048,
            maxBytes: 1024 * 1024,
        });
        assert.equal(webm.normalizedMimeType, 'audio/webm');
        assert.equal(webm.resolvedExt, '.webm');

        const ogg = validateUploadMetadata({
            fileName: 'voice_note.ogg',
            mimeType: 'audio/ogg; codecs=opus',
            fileSize: 2048,
            maxBytes: 1024 * 1024,
        });
        assert.equal(ogg.normalizedMimeType, 'audio/ogg');

        const mp4 = validateUploadMetadata({
            fileName: 'voice_note.m4a',
            mimeType: 'audio/mp4;codecs=mp4a.40.2',
            fileSize: 2048,
            maxBytes: 1024 * 1024,
        });
        assert.equal(mp4.normalizedMimeType, 'audio/mp4');

        assert.throws(
            () =>
                validateUploadMetadata({
                    fileName: 'bad.html',
                    mimeType: 'text/html; charset=utf-8',
                    fileSize: 512,
                    maxBytes: 1024 * 1024,
                }),
            (err: unknown) => err instanceof BadRequestError && err.code === 'UNSUPPORTED_MEDIA_TYPE'
        );
    });
});
