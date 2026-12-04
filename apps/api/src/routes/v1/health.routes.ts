import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../../config/env.js';
import type { SupabaseBackend } from '../../plugins/supabase.js';
import { createHealthController } from '../../controllers/health.controller.js';

export async function healthRoutes(
    app: FastifyInstance,
    opts: { appConfig: AppConfig; supabase: SupabaseBackend }
) {
    const ctrl = createHealthController(opts.appConfig, opts.supabase);
    app.get('/', ctrl.liveness);
    app.get('/ready', ctrl.readiness);
}
