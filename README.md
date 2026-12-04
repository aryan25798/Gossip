# Gossip (NovaChat)

Modern, real-time messaging, calling, status, and moderation platform built with a React 19 + Vite frontend, a Fastify + TypeScript modular monolith backend, and Supabase (PostgreSQL, Auth, Realtime, Storage).

## Workspace Architecture

- `apps/web` (`@gossip/web`): React 19, Vite, TypeScript/JSX, Tailwind CSS, TanStack Query, Zustand, PWA (`vite-plugin-pwa`).
- `apps/api` (`@gossip/api`): Node.js, Fastify 5, TypeScript modular monolith (`routes` -> `controllers` -> `services` -> `repositories`), WebSocket gateway (`/ws`), Gemini AI proxy, WebRTC TURN/STUN proxy, and RBAC moderation API.
- `packages/shared` (`@gossip/shared`): Shared domain types, API envelope contracts, and upload/media constants.
- `supabase/migrations`: Reconciled PostgreSQL Row-Level Security (RLS), SECURITY DEFINER RPCs, column protection triggers, and storage MIME enforcement.

## Local Development

1. Copy environment templates and configure your Supabase project values:
   - Root `.env` from `.env.example` (never commit `.env`; keep `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `METERED_API_KEY` backend-only).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the Fastify backend (`http://localhost:5000`):
   ```bash
   npm run dev:api
   ```
4. Start the Vite frontend (`http://localhost:5173`):
   ```bash
   npm run dev
   ```

## Verification Commands

- `npm run build:api` — Build `@gossip/shared` and `@gossip/api`
- `npm run typecheck` — TypeScript check across `@gossip/shared`, `@gossip/api`, and `@gossip/web`
- `npm run lint` — ESLint across the repository
- `npm run test:api` — Run automated API unit & integration test suites
- `npm run build` — Build production web bundle to `dist/`

## Deployment

- **Frontend (Vercel):** Configured via `vercel.json` (`npm run build` -> `dist/`). Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL` (e.g. `https://<api-host>/api/v1`), and optional `VITE_GOOGLE_CLIENT_ID` from `.env.production.example`.
- **Backend (Docker / Render / Koyeb):** Use `apps/api/Dockerfile` (`EXPOSE 5000`, `HEALTHCHECK` on `/health`). Provide private backend environment variables (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CORS_ORIGIN`, optional `GEMINI_API_KEY`, `METERED_DOMAIN`, `METERED_API_KEY`).
