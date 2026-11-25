import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPilotStore, PilotError } from './store.mjs';

const DEFAULT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function requireAccess(actor, permission) {
  if (!actor) throw new PilotError(401, 'unauthorized', 'A valid bearer token is required.');
  const session = actor.kind === 'session';
  const purchaser = session && ['buyer', 'renter'].includes(actor.role);
  const allowed = {
    'catalog:read': session || actor.scopes.includes('catalog:read'),
    'quotes:write': purchaser || actor.scopes.includes('quotes:write'),
    'orders:write': purchaser || actor.scopes.includes('orders:write'),
    // Host and partner sessions are members without purchasing rights, so they cannot read an organization's orders.
    'orders:read': session ? !['host', 'partner'].includes(actor.role) : actor.scopes.includes('orders:read'),
    buyer: session && ['buyer', 'renter'].includes(actor.role),
    operator: session && ['operator', 'staff'].includes(actor.role),
    session,
  };
  if (!allowed[permission]) throw new PilotError(403, 'forbidden', 'This action requires a different role or scope.');
  return actor;
}

async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new PilotError(415, 'unsupported_media_type', 'Send an application/json request body.');
  }
  // Keep reading oversized bodies so the server can return a structured 413 instead of resetting the connection.
  let tooLarge = false;
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) tooLarge = true;
    if (!tooLarge) chunks.push(chunk);
  }
  if (tooLarge) throw new PilotError(413, 'body_too_large', 'The request body exceeds 8 KB.');
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected object');
    return value;
  } catch {
    throw new PilotError(400, 'invalid_json', 'Send a valid JSON object.');
  }
}

function createRateLimiter() {
  const windows = new Map();
  let windowStart = 0;
  return (key, limit) => {
    const timestamp = Date.now();
    if (timestamp >= windowStart + 60_000) {
      windowStart = timestamp;
      windows.clear();
    }
    const count = (windows.get(key) ?? 0) + 1;
    windows.set(key, count);
    if (count > limit) throw new PilotError(429, 'rate_limited', 'The demo request limit has been reached.');
  };
}

export function createPilotHandler({ store, origins = DEFAULT_ORIGINS }) {
  const allowedOrigins = new Set(origins.map(origin => {
    const parsed = new URL(origin);
    if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.protocol !== 'http:' || parsed.origin !== origin) {
      throw new Error('Demo browser origins must be exact loopback HTTP origins.');
    }
    return origin;
  }));
  const rateLimit = createRateLimiter();

  return async (request, response) => {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Vary', 'Origin');
    const send = (status, body) => {
      response.statusCode = status;
      response.end(JSON.stringify(body));
    };

    try {
      const host = request.headers.host ?? '';
      if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) {
        throw new PilotError(403, 'invalid_host', 'The demo API requires a loopback host.');
      }
      const origin = request.headers.origin;
      if (origin && !allowedOrigins.has(origin)) throw new PilotError(403, 'origin_denied', 'Browser origin not allowed.');
      if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
      const method = request.method;
      if (method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key');
        return send(204);
      }
      rateLimit(`ip:${request.socket.remoteAddress}`, 300);
      const path = new URL(request.url, 'http://127.0.0.1').pathname;
      const authHeader = request.headers.authorization;
      const token = /^Bearer ([^\s]+)$/i.exec(authHeader ?? '')?.[1];
      const actor = store.authenticate(token);
      if (authHeader !== undefined && actor === undefined) {
        throw new PilotError(401, 'unauthorized', 'A valid bearer token is required.');
      }
      if (actor) rateLimit(`actor:${actor.id}`, 120);
      const access = (permission) => requireAccess(actor, permission);

      if (method === 'GET' && path === '/api/pilot/health') return send(200, { demo: true, status: 'ok' });
      if (method === 'POST' && path === '/api/pilot/session') {
        rateLimit(`sessions:${request.socket.remoteAddress}`, 20);
        const { role, organizationId = 'demo-acme' } = await readJson(request);
        return send(201, store.startSession(role, organizationId));
      }
      if (method === 'GET' && path === '/api/v1/catalog') {
        if (actor) access('catalog:read');
        return send(200, { demo: true, items: store.catalog() });
      }
      if (method === 'POST' && path === '/api/v1/quotes') {
        const procurement = access('quotes:write');
        const { sku, quantity } = await readJson(request);
        return send(201, { quote: store.createQuote(procurement, sku, quantity) });
      }
      if (path === '/api/v1/orders') {
        if (method === 'GET') return send(200, { orders: store.orders(access('orders:read')) });
        if (method === 'POST') {
          const procurement = access('orders:write');
          const { quoteId } = await readJson(request);
          const { order, created } = store.createOrder(procurement, quoteId, request.headers['idempotency-key']);
          return send(created ? 201 : 200, { order });
        }
      }
      const orderPath = /^\/api\/v1\/orders\/([\w-]+)$/.exec(path);
      if (method === 'GET' && orderPath) return send(200, { order: store.order(access('orders:read'), orderPath[1]) });
      const actionPath = /^\/api\/pilot\/orders\/([\w-]+)\/(pay|deliver|refund)$/.exec(path);
      if (method === 'POST' && actionPath) {
        const [, id, action] = actionPath;
        return send(200, { order: store.changeOrder(access(action === 'pay' ? 'buyer' : 'operator'), id, action) });
      }
      if (path === '/api/v1/keys') {
        if (method === 'GET') return send(200, { keys: store.keys(access('buyer')) });
        if (method === 'POST') {
          const buyer = access('buyer');
          const { name, scopes } = await readJson(request);
          return send(201, store.createKey(buyer, name, scopes));
        }
      }
      const keyPath = /^\/api\/v1\/keys\/([\w-]+)$/.exec(path);
      if (method === 'DELETE' && keyPath) return send(200, { key: store.revokeKey(access('buyer'), keyPath[1]) });
      if (method === 'GET' && path === '/api/pilot/inventory') {
        access('operator');
        return send(200, { machines: store.inventory() });
      }
      const resetPath = /^\/api\/pilot\/machines\/([\w-]+)\/reset$/.exec(path);
      if (method === 'POST' && resetPath) return send(200, { machine: store.resetMachine(access('operator'), resetPath[1]) });
      if (method === 'GET' && path === '/api/pilot/audit') {
        access('operator');
        return send(200, { events: store.auditEvents() });
      }
      // Membership demo. Role and ownership rules live in the store; API keys never reach these routes.
      if (method === 'GET' && path === '/api/v1/membership/terms') return send(200, { terms: store.membershipTerms() });
      if (path === '/api/v1/members') {
        if (method === 'GET') return send(200, { member: store.member(access('session')) });
        if (method === 'POST') {
          const { displayName } = await readJson(request);
          const { member, created } = store.registerMember(access('session'), displayName);
          return send(created ? 201 : 200, { member });
        }
      }
      if (method === 'GET' && path === '/api/pilot/members') return send(200, { members: store.members(access('operator')) });
      const verifyPath = /^\/api\/pilot\/members\/([\w-]+)\/verify$/.exec(path);
      if (method === 'POST' && verifyPath) {
        const { tier } = await readJson(request);
        return send(200, { member: store.verifyMember(access('operator'), verifyPath[1], tier) });
      }
      if (path === '/api/v1/listings') {
        if (method === 'GET') return send(200, { demo: true, listings: store.listings(access('session')) });
        if (method === 'POST') return send(201, { listing: store.createListing(access('session'), await readJson(request)) });
      }
      const listingReviewPath = /^\/api\/pilot\/listings\/([\w-]+)\/review$/.exec(path);
      if (method === 'POST' && listingReviewPath) {
        const { decision } = await readJson(request);
        return send(200, { listing: store.reviewListing(access('operator'), listingReviewPath[1], decision) });
      }
      if (path === '/api/v1/bookings') {
        if (method === 'GET') return send(200, { demo: true, bookings: store.bookings(access('session')) });
        if (method === 'POST') return send(201, { booking: store.createBooking(access('session'), await readJson(request)) });
      }
      const bookingAction = /^\/api\/v1\/bookings\/([\w-]+)\/(accept|pay|cancel)$/.exec(path);
      if (method === 'POST' && bookingAction) {
        return send(200, { booking: store.changeBooking(access('session'), bookingAction[1], bookingAction[2]) });
      }
      const bookingReviews = /^\/api\/v1\/bookings\/([\w-]+)\/reviews$/.exec(path);
      if (method === 'POST' && bookingReviews) {
        return send(201, { booking: store.createReview(access('session'), bookingReviews[1], await readJson(request)) });
      }
      const deliverPath = /^\/api\/pilot\/bookings\/([\w-]+)\/deliver$/.exec(path);
      if (method === 'POST' && deliverPath) {
        const staff = access('operator');
        // A partner is optional, so this action also accepts a request without a body.
        const body = request.headers['content-type'] ? await readJson(request) : {};
        return send(200, { booking: store.changeBooking(staff, deliverPath[1], 'deliver', body) });
      }
      if (method === 'GET' && path === '/api/v1/settlements') return send(200, { demo: true, settlements: store.settlements(access('session')) });
      throw new PilotError(404, 'not_found', 'Resource not found.');
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof PilotError) {
        if (error.status === 429) response.setHeader('Retry-After', '60');
        return send(error.status, { error: { code: error.code, message: error.message } });
      }
      console.error('Pilot API failure', error);
      return send(500, { error: { code: 'internal_error', message: 'The demo could not handle this request.' } });
    }
  };
}

export function createPilotServer(options) {
  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, createPilotHandler(options));
}

function start() {
  if (process.env.REMOTEMAC_DEMO !== '1') {
    console.error('The local pilot requires REMOTEMAC_DEMO=1.');
    process.exitCode = 1;
    return;
  }
  const port = Number(process.env.REMOTEMAC_API_PORT ?? 3031);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid REMOTEMAC_API_PORT.');
  const filename = resolve(process.env.REMOTEMAC_DEMO_DB ?? fileURLToPath(new URL('./.state/pilot.sqlite', import.meta.url)));
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const store = createPilotStore(filename);
  const origins = process.env.REMOTEMAC_DEMO_ORIGINS?.split(',').map(origin => origin.trim());
  const server = createPilotServer({ store, origins });
  server.listen(port, '127.0.0.1', () => console.log(`remotemac.ai demo API on http://127.0.0.1:${port}`));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close(() => store.close()));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
