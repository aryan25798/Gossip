import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../../..');

// Load workspace root .env cleanly without overwriting externally provided environment variables
dotenv.config({ path: path.resolve(repoRoot, '.env') });

const EnvSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173'),
    SUPABASE_URL: z.string().trim().optional().default(''),
    VITE_SUPABASE_URL: z.string().trim().optional().default(''),
    SUPABASE_SERVICE_ROLE_KEY: z.string().trim().optional().default(''),
    SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
    VITE_SUPABASE_ANON_KEY: z.string().trim().optional().default(''),
    DATABASE_URL: z.string().trim().optional().default(''),
    GEMINI_API_KEY: z.string().trim().optional().default(''),
    GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
    OPENAI_API_KEY: z.string().trim().optional().default(''),
    OPENAI_MODEL: z.string().trim().min(1).default('gpt-4o-mini'),
    OPENAI_IMAGE_MODEL: z.string().trim().min(1).default('gpt-image-1'),
    OPENAI_TRANSCRIBE_MODEL: z.string().trim().min(1).default('gpt-4o-mini-transcribe'),
    AI_DEFAULT_PROVIDER: z.enum(['auto', 'openai', 'gemini']).default('auto'),
    AI_FALLBACK_ENABLED: z
        .union([z.boolean(), z.string()])
        .optional()
        .default(true)
        .transform((v) => (typeof v === 'boolean' ? v : v.toLowerCase() !== 'false' && v !== '0')),
    AI_CREDENTIALS_ENCRYPTION_KEY: z.string().trim().optional().default(''),
    METERED_DOMAIN: z.string().trim().optional().default(''),
    METERED_API_KEY: z.string().trim().optional().default(''),
    TURN_SERVER_URL: z.string().trim().optional().default(''),
    TURN_USERNAME: z.string().trim().optional().default(''),
    TURN_CREDENTIAL: z.string().trim().optional().default(''),
    VAPID_PUBLIC_KEY: z.string().trim().optional().default(''),
    VAPID_PRIVATE_KEY: z.string().trim().optional().default(''),
    VAPID_SUBJECT: z.string().trim().optional().default('mailto:admin@novachat.app'),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    AI_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(50 * 1024 * 1024),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

export interface AppConfig {
    nodeEnv: 'development' | 'test' | 'production';
    port: number;
    host: string;
    corsOrigins: string[];
    supabaseUrl: string;
    supabaseServiceRoleKey: string;
    supabaseAnonKey: string;
    databaseUrl: string;
    geminiApiKey: string;
    geminiModel: string;
    openaiApiKey: string;
    openaiModel: string;
    openaiImageModel: string;
    openaiTranscribeModel: string;
    aiDefaultProvider: 'auto' | 'openai' | 'gemini';
    aiFallbackEnabled: boolean;
    aiCredentialsEncryptionKey: string;
    meteredDomain: string;
    meteredApiKey: string;
    turnServerUrl: string;
    turnUsername: string;
    turnCredential: string;
    vapidPublicKey: string;
    vapidPrivateKey: string;
    vapidSubject: string;
    rateLimitMax: number;
    rateLimitWindowMs: number;
    aiRateLimitMax: number;
    maxUploadBytes: number;
    logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
    supabaseConfigured: boolean;
    geminiConfigured: boolean;
    openaiConfigured: boolean;
    aiConfigured: boolean;
    meteredConfigured: boolean;
    vapidConfigured: boolean;
}

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppConfig {
    const parsed = EnvSchema.parse(raw);

    const supabaseUrl = parsed.SUPABASE_URL || parsed.VITE_SUPABASE_URL || '';
    const supabaseServiceRoleKey = parsed.SUPABASE_SERVICE_ROLE_KEY || '';
    const supabaseAnonKey = parsed.SUPABASE_ANON_KEY || parsed.VITE_SUPABASE_ANON_KEY || '';

    const corsOrigins = parsed.CORS_ORIGIN
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);

    const supabaseConfigured = Boolean(supabaseUrl && supabaseServiceRoleKey);
    const geminiConfigured = Boolean(parsed.GEMINI_API_KEY);
    const openaiConfigured = Boolean(parsed.OPENAI_API_KEY);
    const aiConfigured = geminiConfigured || openaiConfigured;
    const meteredConfigured = Boolean(parsed.METERED_DOMAIN && parsed.METERED_API_KEY);
    const vapidConfigured = Boolean(parsed.VAPID_PUBLIC_KEY && parsed.VAPID_PRIVATE_KEY);

    if (parsed.NODE_ENV === 'production' && !supabaseConfigured) {
        throw new Error('FATAL: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in production.');
    }

    return {
        nodeEnv: parsed.NODE_ENV,
        port: parsed.PORT,
        host: parsed.HOST,
        corsOrigins,
        supabaseUrl,
        supabaseServiceRoleKey,
        supabaseAnonKey,
        databaseUrl: parsed.DATABASE_URL,
        geminiApiKey: parsed.GEMINI_API_KEY,
        geminiModel: parsed.GEMINI_MODEL,
        openaiApiKey: parsed.OPENAI_API_KEY,
        openaiModel: parsed.OPENAI_MODEL,
        openaiImageModel: parsed.OPENAI_IMAGE_MODEL,
        openaiTranscribeModel: parsed.OPENAI_TRANSCRIBE_MODEL,
        aiDefaultProvider: parsed.AI_DEFAULT_PROVIDER,
        aiFallbackEnabled: parsed.AI_FALLBACK_ENABLED,
        aiCredentialsEncryptionKey: parsed.AI_CREDENTIALS_ENCRYPTION_KEY,
        meteredDomain: parsed.METERED_DOMAIN,
        meteredApiKey: parsed.METERED_API_KEY,
        turnServerUrl: parsed.TURN_SERVER_URL,
        turnUsername: parsed.TURN_USERNAME,
        turnCredential: parsed.TURN_CREDENTIAL,
        vapidPublicKey: parsed.VAPID_PUBLIC_KEY,
        vapidPrivateKey: parsed.VAPID_PRIVATE_KEY,
        vapidSubject: parsed.VAPID_SUBJECT,
        rateLimitMax: parsed.RATE_LIMIT_MAX,
        rateLimitWindowMs: parsed.RATE_LIMIT_WINDOW_MS,
        aiRateLimitMax: parsed.AI_RATE_LIMIT_MAX,
        maxUploadBytes: parsed.MAX_UPLOAD_BYTES,
        logLevel: parsed.LOG_LEVEL || (parsed.NODE_ENV === 'test' ? 'silent' : 'info'),
        supabaseConfigured,
        geminiConfigured,
        openaiConfigured,
        aiConfigured,
        meteredConfigured,
        vapidConfigured,
    };
}
