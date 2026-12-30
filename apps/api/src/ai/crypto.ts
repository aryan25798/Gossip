import crypto from 'node:crypto';
import { ServiceUnavailableError } from '../plugins/errorHandler.js';

function deriveKey(masterKey: string): Buffer {
    const trimmed = masterKey.trim();
    if (!trimmed) {
        throw new ServiceUnavailableError(
            'Credential encryption is not configured on the server. Set AI_CREDENTIALS_ENCRYPTION_KEY.',
            'AI_ENCRYPTION_UNCONFIGURED'
        );
    }
    return crypto.createHash('sha256').update(trimmed).digest();
}

export function encryptSecret(
    plaintext: string,
    masterKey: string
): { encryptedKey: string; keyIv: string; keyTag: string } {
    const key = deriveKey(masterKey);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext.trim(), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
        encryptedKey: encrypted.toString('base64'),
        keyIv: iv.toString('base64'),
        keyTag: tag.toString('base64'),
    };
}

export function decryptSecret(
    encryptedKey: string,
    keyIv: string,
    keyTag: string,
    masterKey: string
): string {
    const key = deriveKey(masterKey);
    const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(keyIv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(keyTag, 'base64'));
    const decrypted = Buffer.concat([
        decipher.update(Buffer.from(encryptedKey, 'base64')),
        decipher.final(),
    ]);
    return decrypted.toString('utf8');
}

export function maskApiKey(rawKey: string): string {
    const trimmed = (rawKey || '').trim();
    if (trimmed.length <= 8) return '••••••••';
    const prefix = trimmed.startsWith('sk-')
        ? 'sk-'
        : trimmed.startsWith('AIza')
        ? 'AIza'
        : trimmed.slice(0, 3);
    const suffix = trimmed.slice(-4);
    return `${prefix}••••••${suffix}`;
}
