import { createPublicKey, verify } from 'node:crypto';

// Same Vercel signing keys as hjdk-api/lib/oidcverify.js. Limit private site-query reads to hnkjn.me production.
const ISSUERS = new Set(['https://oidc.vercel.com/henq', 'https://oidc.vercel.com']);
const SUBJECT = 'owner:henq:project:hjdk-api:environment:production';
const AUDIENCE = 'https://vercel.com/henq';
const jwksCache = new Map();

async function keys(issuer, now) {
  const cached = jwksCache.get(issuer);
  if (cached && cached.until > now) return cached.keys;
  const r = await fetch(issuer + '/.well-known/jwks', { redirect: 'error', signal: AbortSignal.timeout(2500) });
  if (!r.ok) return [];
  const j = await r.json();
  if (!Array.isArray(j.keys)) return [];
  jwksCache.set(issuer, { keys: j.keys, until: now + 5 * 60 * 1000 });
  return j.keys;
}

export async function isHnkjnProductie(authorization, now = Date.now()) {
  const b = typeof authorization === 'string' && authorization.length <= 8192 &&
    /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/i.exec(authorization);
  if (!b) return false;
  try {
    const [, head, payload, signature] = b;
    const h = JSON.parse(Buffer.from(head, 'base64url'));
    const p = JSON.parse(Buffer.from(payload, 'base64url'));
    const time = Math.floor(now / 1000);
    if (h.alg !== 'RS256' || typeof h.kid !== 'string' || (h.crit?.length ?? 0) > 0) return false;
    if (!ISSUERS.has(p.iss) || p.sub !== SUBJECT || ![p.aud].flat().includes(AUDIENCE) || !Number.isSafeInteger(p.exp) || p.exp <= time) return false;
    if (p.nbf != null && (!Number.isSafeInteger(p.nbf) || p.nbf > time)) return false;
    const jwk = (await keys(p.iss, now)).find(k => k.kid === h.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig') && (!k.alg || k.alg === 'RS256'));
    if (!jwk) return false;
    return verify('RSA-SHA256', Buffer.from(head + '.' + payload), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}
