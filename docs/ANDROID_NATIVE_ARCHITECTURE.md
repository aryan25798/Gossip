# Gossip — Native Android Architecture Blueprint

## Current Capability Boundary (Web PWA vs. Native Android)

| Capability | Current Web PWA | Native Android Wrapper (Capacitor) |
|---|---|---|
| Real-time chat, polls, disappearing messages | Supported | Supported |
| Active foreground voice & video calling (WebRTC) | Supported | Supported |
| Web Push notifications (messages & calls) | Supported (browser/OS dependent) | Replaced/augmented by FCM high-priority data messages |
| Wake terminated app for incoming call | **Not possible in browsers** | Supported via FCM `priority: high` + `ConnectionService` |
| Lock-screen full-screen incoming call UI | **Not possible in browsers** | Supported via `USE_FULL_SCREEN_INTENT` + Telecom API |
| Background ongoing call audio + mic survival | Limited by mobile OS suspension | Supported via `FOREGROUND_SERVICE_MICROPHONE` / `CAMERA` |
| Native Bluetooth / earpiece audio routing | Limited (`setSinkId` partial) | Supported via Android AudioManager / Telecom |

## Recommended Native Path

1. **Wrap `dist/` with Capacitor** (`@capacitor/core`, `@capacitor/android`):
   - Preserves the entire React 19 + Vite frontend (`apps/web`) and Fastify API (`apps/api`) with zero rewrite.
   - Configure `capacitor.config.ts` pointing `webDir` to `dist` and `server.androidScheme` to `https`.
2. **Add FCM High-Priority Signaling Push:**
   - Create `public.device_push_tokens` table storing `{ user_id, platform, token, updated_at }`.
   - When `POST /api/v1/calls/initiate` creates a call and the receiver is offline/backgrounded, send an FCM **data-only** message with `android.priority: "HIGH"` and `ttl: "45s"` containing `{ type: "CALL_INCOMING", callId, callerName, callType }`.
3. **Android Telecom / `ConnectionService` Integration:**
   - Register a self-managed `ConnectionService` in `AndroidManifest.xml` with:
     - `android.permission.MANAGE_OWN_CALLS`
     - `android.permission.USE_FULL_SCREEN_INTENT` (Android 14+ requires checking `canUseFullScreenIntent()`)
     - `android.permission.FOREGROUND_SERVICE_MICROPHONE`
     - `android.permission.FOREGROUND_SERVICE_CAMERA`
     - `android.permission.POST_NOTIFICATIONS` (Android 13+ runtime permission)
   - On FCM `CALL_INCOMING`, call `POST /api/v1/calls/:id/ringing` immediately, verify call is still active via `GET /api/v1/calls/active` (prevent stale phantom rings!), and display the native full-screen incoming call notification with **Accept** and **Decline** intents wired to `POST /api/v1/calls/:id/accept` and `/reject`.
4. **Foreground Service for Active Calls:**
   - Start a foreground service (`microphone` for voice, `microphone|camera` for video) on call accept, and stop it atomically on `CALL_END`, `CALL_CANCEL`, `CALL_REJECT`, or `CALL_TIMEOUT`.
5. **Security Rules:**
   - Never embed Firebase Admin service accounts or Supabase service-role keys inside the APK.
   - Always validate call state authoritatively against the Fastify backend before displaying or answering a call.
