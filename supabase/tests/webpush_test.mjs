// Checks the website-notification code in send-push/index.ts against independent implementations:
// decrypts with http_ece (the library web-push uses) and verifies the VAPID signature with jose.
// Run: npm i http_ece@1.2.0 jose@5.9.6 typescript@5.6.3 (anywhere), then
//      NODE_PATH=<that>/node_modules node supabase/tests/webpush_test.mjs
import fs from 'node:fs'; import { createRequire } from 'node:module'; import crypto from 'node:crypto';
const require = createRequire(process.env.NODE_PATH + '/');
const ts = require('typescript'), ece = require('http_ece'), jose = require('jose');
const src = fs.readFileSync(new URL('../functions/send-push/index.ts', import.meta.url), 'utf8');
const part = src.slice(src.indexOf('// WEBPUSH-BEGIN'), src.indexOf('// WEBPUSH-END'));
const js = ts.transpileModule(part + '\nexport { newVapidJwk, vapidFromJwk, webPushRequest, b64u };', { compilerOptions: { target: 'es2022', module: 'es2022' } }).outputText;
const M = await import('data:text/javascript,' + encodeURIComponent(js));
let ok = 0; const check = (c, what) => { if (!c) { console.error('FAIL', what); process.exit(1); } ok++; console.log('ok  ', what); };

// a "browser": its own key pair and auth secret
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const auth = crypto.randomBytes(16);
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: M.b64u(ua.getPublicKey()), auth: M.b64u(auth) } };
const jwk = await M.newVapidJwk(); const v = await M.vapidFromJwk(jwk);
const msg = { title: 'Flash Flood Warning for your area', body: 'Until Mon 6:00 PM. Move to higher ground now. ✓ ünïcode', url: '#today' };
const q = await M.webPushRequest(sub, msg, v, 'https://isaacalmighty.github.io/smokies-live/', true);
const body = Buffer.from(q.init.body);
const plain = ece.decrypt(body, { version: 'aes128gcm', privateKey: ua, authSecret: auth });
check(JSON.stringify(JSON.parse(plain.toString('utf8'))) === JSON.stringify(msg), 'http_ece decrypts the message exactly');
check(body.readUInt32BE(16) === 4096 && body[20] === 65, 'aes128gcm header (record size, key id length)');
const h = q.init.headers;
check(h['content-encoding'] === 'aes128gcm' && h.urgency === 'high' && +h.ttl > 0, 'push headers');
const [, t, k] = h.authorization.match(/^vapid t=([^,]+), k=(.+)$/);
check(Buffer.from(k, 'base64url').length === 65 && Buffer.from(k, 'base64url')[0] === 4, 'public key is a 65-byte uncompressed P-256 point');
const pubJwk = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y };
const { payload } = await jose.jwtVerify(t, await jose.importJWK(pubJwk, 'ES256'));
check(payload.aud === 'https://fcm.googleapis.com' && payload.sub.startsWith('https://') && payload.exp - Date.now() / 1000 < 24 * 3600, 'VAPID token verifies (audience, subject, under 24 h)');
// public key in the header matches the signing key
const x = Buffer.from(k, 'base64url').subarray(1, 33).toString('base64url');
check(x === jwk.x, 'header key matches signing key');
// a second message uses a fresh salt and key
const q2 = await M.webPushRequest(sub, msg, v, 'https://x.example/', false);
check(Buffer.compare(Buffer.from(q2.init.body).subarray(0, 16), body.subarray(0, 16)) !== 0, 'fresh salt per message');
console.log(`\n${ok} checks passed`);
