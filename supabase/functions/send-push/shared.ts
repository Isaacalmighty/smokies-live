// Smokies Live send-push, file 2 of 7: shared.ts
// Shared pieces: the database connection and phone-app sign-in (Firebase for Android, Apple for iPhone).
// In Supabase: this must be its own file named exactly shared.ts next to index.ts.
// The last line must say END OF shared.ts. If it doesn't, the paste got cut off: paste it again.
import { createClient } from 'npm:@supabase/supabase-js@2.79.0';
import { importPKCS8, SignJWT } from 'npm:jose@5.9.6';

export const env = (k: string) => Deno.env.get(k) ?? '';
export const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
export const SITE = env('SITE_URL') || 'https://smokieslive.tech/';
export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, apikey, x-client-info', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
export const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'content-type': 'application/json' } });

/* ---------------- phone apps (Firebase for Android, Apple for iPhone) ---------------- */
export let fcmToken = { value: '', exp: 0 };
export async function fcmAccess(sa: any) {
  if (fcmToken.exp > Date.now() + 60_000) return fcmToken.value;
  const key = await importPKCS8(sa.private_key, 'RS256');
  const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' }).setIssuer(sa.client_email).setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt().setExpirationTime('1h').sign(key);
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  const j = await r.json(); fcmToken = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 }; return fcmToken.value;
}

export let apnsJwt = { value: '', exp: 0 };
export async function apnsAuth() {
  if (apnsJwt.exp > Date.now()) return apnsJwt.value;
  const key = await importPKCS8(env('APNS_KEY').replace(/\\n/g, '\n'), 'ES256');
  apnsJwt.value = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: env('APNS_KEY_ID') }).setIssuer(env('APNS_TEAM_ID')).setIssuedAt().sign(key);
  apnsJwt.exp = Date.now() + 40 * 60_000; return apnsJwt.value;
}

export const PART_SHARED = 'ok'; // END OF shared.ts
