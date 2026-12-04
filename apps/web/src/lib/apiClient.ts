import type { ApiResponse } from '@gossip/shared';
import { supabase } from '../supabase';

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export const API_BASE_URL: string = RAW_API_BASE
    ? (RAW_API_BASE.endsWith('/api/v1') ? RAW_API_BASE : `${RAW_API_BASE}/api/v1`)
    : '';
export const isApiConfigured: boolean = Boolean(API_BASE_URL);

export class ApiClientError extends Error {
    public readonly status: number;
    public readonly code: string;
    public readonly details?: unknown;

    constructor(status: number, code: string, message: string, details?: unknown) {
        super(message);
        this.name = 'ApiClientError';
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

export async function apiRequest<T>(
    endpoint: string,
    options: {
        method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
        body?: unknown;
        headers?: Record<string, string>;
        signal?: AbortSignal;
    } = {}
): Promise<T> {
    if (!isApiConfigured) {
        throw new ApiClientError(
            503,
            'API_UNCONFIGURED',
            'Backend API URL (VITE_API_BASE_URL) is not configured.'
        );
    }

    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;

    const headers: Record<string, string> = {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
    };

    const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const response = await fetch(url, {
        method: options.method || 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
    });

    const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
    if (!response.ok || !payload || payload.ok === false) {
        const errCode = payload && payload.ok === false ? payload.error.code : `HTTP_${response.status}`;
        const errMessage =
            payload && payload.ok === false
                ? payload.error.message
                : `API request failed with status ${response.status}`;
        const errDetails = payload && payload.ok === false ? payload.error.details : undefined;
        throw new ApiClientError(response.status, errCode, errMessage, errDetails);
    }

    return payload.data;
}
