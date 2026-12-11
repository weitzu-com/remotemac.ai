const sessionCookie = '__Host-remotemac-orders';
const sessionLifetime = 8 * 60 * 60 * 1000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

export class AccessError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function unauthenticated() {
  return new AccessError(401, 'identity_required', 'A verified organization sign-in is required.');
}

function decodeBase64Url(part) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw unauthenticated();
  return Uint8Array.from(atob(part.replaceAll('-', '+').replaceAll('_', '/')), byte => byte.charCodeAt(0));
}

function decodeJson(part) {
  return JSON.parse(decoder.decode(decodeBase64Url(part)));
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function tokenHash(token) {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
}

function parseAccessConfiguration(env) {
  const domain = env.ACCESS_TEAM_DOMAIN;
  const audience = env.ACCESS_AUDIENCE;
  if (typeof domain !== 'string' || !/^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/.test(domain) ||
      typeof audience !== 'string' || !/^[a-f0-9]{64}$/i.test(audience)) {
    throw new AccessError(503, 'identity_unavailable', 'Organization sign-in is not configured.');
  }
  return { issuer: 'https://' + domain, audience };
}

// Signing keys rotate. Cache successful listings briefly and refresh on an unfamiliar key ID.
const certificates = new Map();

async function findKey(issuer, kid, now, fetchImpl) {
  let cached = certificates.get(issuer);
  if (cached?.expiresAt > now) {
    const match = cached.keys.find(key => key.kid === kid);
    if (match) return match;
    // A refresh may discover a rotation; bound requests triggered by unknown key IDs.
    if (cached.fetchedAt + 30_000 > now) throw unauthenticated();
  }
  const response = await fetchImpl(issuer + '/cdn-cgi/access/certs', {
    headers: { Accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(5_000),
  }).catch(() => null);
  if (!response?.ok) throw new AccessError(503, 'identity_unavailable', 'The identity verifier could not be reached.');
  const payload = await response.json().catch(() => null);
  if (!Array.isArray(payload?.keys)) {
    throw new AccessError(503, 'identity_unavailable', 'The identity verifier returned an unexpected response.');
  }
  cached = { keys: payload.keys, expiresAt: now + 300_000, fetchedAt: now };
  certificates.set(issuer, cached);
  return cached.keys.find(key => key.kid === kid) ?? null;
}

async function verifyAccessIdentity(token, env, now, fetchImpl) {
  const { issuer, audience } = parseAccessConfiguration(env);
  if (typeof token !== 'string' || token.length > 12_000) throw unauthenticated();
  const parts = token.split('.');
  if (parts.length !== 3) throw unauthenticated();
  const [header, payload, signature] = parts;
  let protectedHeader;
  let claims;
  let signatureBytes;
  try {
    protectedHeader = decodeJson(header);
    claims = decodeJson(payload);
    signatureBytes = decodeBase64Url(signature);
  } catch {
    throw unauthenticated();
  }
  const timestamp = Math.floor(now / 1000);
  const audiences = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
  const email = typeof claims?.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (protectedHeader?.alg !== 'RS256' || typeof protectedHeader.kid !== 'string' ||
      protectedHeader.kid.length > 150 || claims?.iss !== issuer || !audiences.includes(audience) ||
      claims.type !== 'app' || !Number.isSafeInteger(claims.exp) || claims.exp <= timestamp ||
      !Number.isSafeInteger(claims.iat) || claims.iat > timestamp + 30 ||
      (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > timestamp + 30)) ||
      typeof claims.sub !== 'string' || !claims.sub ||
      email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.startsWith('non_identity@') || claims.email_verified === false) {
    throw unauthenticated();
  }

  const jwk = await findKey(issuer, protectedHeader.kid, now, fetchImpl);
  if (jwk?.kty !== 'RSA' || (jwk.alg && jwk.alg !== 'RS256')) throw unauthenticated();
  let valid;
  try {
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    valid = await crypto.subtle.verify(algorithm, key, signatureBytes, encoder.encode(header + '.' + payload));
  } catch {
    throw unauthenticated();
  }
  if (!valid) throw unauthenticated();
  return { email, expiresAt: claims.exp * 1000 };
}

function findCookie(request) {
  const header = request.headers.get('cookie') ?? '';
  for (const field of header.split(';')) {
    const match = /^__Host-remotemac-orders=([\w-]{43})$/.exec(field.trim());
    if (match) return match[1];
  }
  return null;
}

function cookie(value, maxAge) {
  return sessionCookie + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + maxAge;
}

function loginDestination(request) {
  const next = new URL(request.url).searchParams.get('next');
  if (!next || !/^\/(checkout|console)\/?(?:\?|$)/.test(next)) return '/console';
  const url = new URL(next, request.url);
  if (url.pathname.startsWith('/console')) return '/console';
  const order = url.searchParams.get('order');
  return order && /^[A-Za-z0-9_-]{1,80}$/.test(order) ? '/checkout?order=' + encodeURIComponent(order) : '/checkout';
}

export async function signIn(request, env, { now = Date.now(), fetchImpl = fetch } = {}) {
  const { email, expiresAt } = await verifyAccessIdentity(
    request.headers.get('Cf-Access-Jwt-Assertion'), env, now, fetchImpl,
  );
  const member = await env.DB.prepare(
    `SELECT m.email FROM order_members m JOIN order_organizations o ON o.id = m.organization_id
      WHERE m.email = ? AND m.active = 1 AND o.active = 1`,
  ).bind(email).first();
  if (!member) throw new AccessError(403, 'membership_required', 'Your organization has not enabled this account.');

  const prior = findCookie(request);
  const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const expiration = Math.min(now + sessionLifetime, expiresAt);
  const statements = [env.DB.prepare('DELETE FROM order_sessions WHERE expires_at <= ?').bind(now)];
  if (prior) statements.push(env.DB.prepare('DELETE FROM order_sessions WHERE token_hash = ?').bind(await tokenHash(prior)));
  statements.push(env.DB.prepare('INSERT INTO order_sessions(token_hash,email,expires_at) VALUES (?,?,?)')
    .bind(await tokenHash(token), email, expiration));
  await env.DB.batch(statements);
  return new Response(null, {
    status: 303,
    headers: {
      Location: loginDestination(request),
      'Set-Cookie': cookie(token, Math.max(0, Math.floor((expiration - now) / 1000))),
    },
  });
}

export async function getHumanSession(request, env, now = Date.now()) {
  const token = findCookie(request);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT m.email, m.organization_id, m.role
      FROM order_sessions s JOIN order_members m ON m.email = s.email
      JOIN order_organizations o ON o.id = m.organization_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND m.active = 1 AND o.active = 1`,
  ).bind(await tokenHash(token), now).first();
  if (!row) return null;
  return { kind: 'human', id: row.email, email: row.email, organizationId: row.organization_id, role: row.role };
}

export async function signOut(request, env) {
  const token = findCookie(request);
  if (token) await env.DB.prepare('DELETE FROM order_sessions WHERE token_hash = ?').bind(await tokenHash(token)).run();
  // Access owns its separate identity cookie on this hostname.
  return new Response(null, {
    status: 303,
    headers: { Location: '/cdn-cgi/access/logout', 'Set-Cookie': cookie('', 0) },
  });
}
