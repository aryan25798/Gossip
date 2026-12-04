import { parseEnv } from './config/env.js';
import { buildApp } from './app.js';

async function main() {
    const config = parseEnv();
    const app = await buildApp({ config });

    const shutdown = async (signal: string) => {
        app.log.info({ signal }, 'Shutting down Gossip API server...');
        try {
            await app.close();
            process.exit(0);
        } catch (err) {
            app.log.error({ err }, 'Error during server shutdown');
            process.exit(1);
        }
    };

    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));

    try {
        await app.listen({ port: config.port, host: config.host });
        app.log.info(
            {
                port: config.port,
                host: config.host,
                supabaseConfigured: config.supabaseConfigured,
                geminiConfigured: config.geminiConfigured,
                meteredConfigured: config.meteredConfigured,
            },
            'Gossip API server listening'
        );
    } catch (err) {
        app.log.error({ err }, 'Failed to start Gossip API server');
        process.exit(1);
    }
}

void main();
