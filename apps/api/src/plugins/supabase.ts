import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';
import type { AppConfig } from '../config/env.js';

const { Pool } = pg;

export interface VerifiedAuthIdentity {
    id: string;
    email?: string;
    user_metadata?: Record<string, unknown>;
}

export interface SupabaseBackend {
    readonly isConfigured: boolean;
    getAdminClient(): SupabaseClient;
    verifyAccessToken(jwt: string): Promise<VerifiedAuthIdentity | null>;
    checkConnectivity(): Promise<{ supabaseApi: boolean; postgresPool: boolean | null }>;
    close(): Promise<void>;
}

export function createSupabaseBackend(config: AppConfig): SupabaseBackend {
    let adminClient: SupabaseClient | null = null;
    let pgPool: pg.Pool | null = null;

    if (config.supabaseConfigured) {
        adminClient = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
            auth: {
                persistSession: false,
                autoRefreshToken: false,
                detectSessionInUrl: false,
            },
        });
    }

    if (config.databaseUrl) {
        pgPool = new Pool({
            connectionString: config.databaseUrl,
            ssl: config.nodeEnv === 'production' ? { rejectUnauthorized: false } : { rejectUnauthorized: false },
            max: 10,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 5_000,
        });
        pgPool.on('error', (err) => {
            console.error('[PG Pool] Idle client error:', err.message);
        });
    }

    return {
        isConfigured: config.supabaseConfigured,

        getAdminClient(): SupabaseClient {
            if (!adminClient) {
                throw new Error('Supabase admin client is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
            }
            return adminClient;
        },

        async verifyAccessToken(jwt: string): Promise<VerifiedAuthIdentity | null> {
            if (!adminClient || !jwt) return null;
            const { data, error } = await adminClient.auth.getUser(jwt);
            if (error || !data?.user) {
                return null;
            }
            return {
                id: data.user.id,
                email: data.user.email,
                user_metadata: data.user.user_metadata,
            };
        },

        async checkConnectivity() {
            let supabaseApi = false;
            if (adminClient) {
                try {
                    const { error } = await adminClient.from('users').select('id').limit(1);
                    supabaseApi = !error;
                } catch {
                    supabaseApi = false;
                }
            }

            let postgresPool: boolean | null = null;
            if (pgPool) {
                try {
                    await pgPool.query('SELECT 1');
                    postgresPool = true;
                } catch {
                    postgresPool = false;
                }
            }

            return { supabaseApi, postgresPool };
        },

        async close() {
            if (pgPool) {
                await pgPool.end();
                pgPool = null;
            }
        },
    };
}
