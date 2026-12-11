import { AccessError, getHumanSession, signIn, signOut } from './auth.mjs';
import { StoreError, createStore } from './core.mjs';
import { PaymentError, createHostedCheckout, stripeCredentialMatchesMode, verifyStripeWebhook } from './payments.mjs';
import { renderUi } from './ui.mjs';

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function secure(response, requestId) {
  const result = new Response(response.body, response);
  result.headers.set('Cache-Control', 'no-store');
  result.headers.set('X-Content-Type-Options', 'nosniff');
  result.headers.set('Referrer-Policy', 'no-referrer');
  result.headers.set('X-Frame-Options', 'DENY');
  result.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  result.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  result.headers.set('Strict-Transport-Security', 'max-age=31536000');
  result.headers.set('X-Request-Id', requestId);
  return result;
}

async function readBytes(request, limit) {
  if (Number(request.headers.get('Content-Length')) > limit) {
    throw new ApiError(413, 'body_too_large', 'The request body exceeds the maximum size.');
  }
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, 'body_too_large', 'The request body exceeds the maximum size.');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, 'invalid_request_body', 'The request body could not be read.');
  } finally {
    reader.releaseLock();
  }
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
    throw new ApiError(415, 'json_required', 'Send an application/json request body.');
  }
  const bytes = await readBytes(request, 16 * 1024);
  let body;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ApiError(400, 'invalid_json', 'Send a valid JSON object.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'invalid_json', 'Send a valid JSON object.');
  }
  return body;
}

function verifyOrigin(request, origin) {
  if (request.headers.get('Origin') !== origin) {
    throw new ApiError(403, 'invalid_origin', 'Open the ordering console to perform this action.');
  }
}

async function getActor(request, env, store) {
  const credential = request.headers.get('Authorization');
  if (credential !== null) {
    const match = /^Bearer ([^\s]{20,256})$/i.exec(credential);
    const key = match ? await store.authenticateKey(match[1]) : null;
    if (!key) return null;
    const org = await env.DB.prepare('SELECT id FROM order_organizations WHERE id = ? AND active = 1')
      .bind(key.organizationId).first();
    return org ? { ...key, kind: 'agent' } : null;
  }
  return getHumanSession(request, env);
}

function requireActor(actor, predicate) {
  if (!actor) throw new ApiError(401, 'authentication_required', 'Sign in or supply a valid scoped API key.');
  if (!predicate(actor)) throw new ApiError(403, 'forbidden', 'This credential cannot perform this action.');
  return actor;
}

const isBuyer = actor => actor.kind === 'human' && actor.role === 'buyer';
const isOperator = actor => actor.kind === 'human' && actor.role === 'operator';

function canOperate(actor, scope, readonly = false) {
  if (actor.kind === 'agent') return actor.scopes.includes(scope);
  return actor.role === 'buyer' || (readonly && ['viewer', 'operator'].includes(actor.role));
}

function isCheckoutConfigured(env) {
  return stripeCredentialMatchesMode(env.STRIPE_SECRET_KEY, env.MODE) &&
    /^whsec_[A-Za-z0-9_-]+$/.test(env.STRIPE_WEBHOOK_SECRET ?? '');
}

function isOrderingEnabled(env) {
  return env.ORDERING_ENABLED === 'true' && isCheckoutConfigured(env) &&
    (env.MODE === 'test' || typeof env.ORDER_WRITE_LIMITER?.limit === 'function');
}

function requireOrdering(env) {
  if (!isOrderingEnabled(env)) {
    throw new ApiError(503, 'ordering_unavailable', 'This environment is not accepting new orders.');
  }
}

async function limitWrite(env, actor) {
  if (!env.ORDER_WRITE_LIMITER) return;
  const { success } = await env.ORDER_WRITE_LIMITER.limit({ key: actor.organizationId });
  if (!success) throw new ApiError(429, 'rate_limited', 'Your organization reached its ordering limit. Retry shortly.');
}

function checkoutHost(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.origin === 'https://checkout.stripe.com' && !url.username && !url.password;
}

function deliveryInput(body, env) {
  if (typeof body.handoffUrl !== 'string' || !env.HANDOFF_ORIGIN) {
    throw new ApiError(400, 'invalid_handoff', 'Use a link to the approved device handoff portal.');
  }
  let allowed;
  let url;
  try {
    allowed = new URL(env.HANDOFF_ORIGIN);
    url = new URL(body.handoffUrl);
  } catch {
    throw new ApiError(400, 'invalid_handoff', 'Use a link to the approved device handoff portal.');
  }
  if (allowed.protocol !== 'https:' || allowed.origin !== env.HANDOFF_ORIGIN ||
      url.origin !== allowed.origin || url.username || url.password || url.search || url.hash ||
      url.pathname === '/' || body.handoffUrl.length > 700) {
    throw new ApiError(400, 'invalid_handoff', 'Use an approved HTTPS portal link without query parameters or credentials.');
  }
  const handoffNote = body.handoffNote;
  if (handoffNote !== undefined && (typeof handoffNote !== 'string' || handoffNote.length > 500)) {
    throw new ApiError(400, 'invalid_handoff', 'The handoff note must be 500 characters or fewer.');
  }
  return { handoffUrl: url.href, handoffNote: handoffNote?.trim() };
}

async function startCheckout({ env, store, actor, orderId }) {
  requireOrdering(env);
  await limitWrite(env, actor);
  const existing = await store.getCheckout(actor.organizationId, orderId);
  if (!existing?.order) throw new ApiError(404, 'order_not_found', 'The order was not found.');
  if (existing.order.status !== 'pending_payment') {
    throw new ApiError(409, 'order_not_payable', 'This order can no longer be paid.');
  }
  if (existing.sessionId) {
    if (existing.mode !== env.MODE || !checkoutHost(existing.url)) {
      throw new ApiError(409, 'invalid_checkout', 'This checkout requires operator review.');
    }
    return json({ url: existing.url });
  }

  const session = await createHostedCheckout({
    order: existing.order,
    origin: env.APP_ORIGIN,
    stripeSecretKey: env.STRIPE_SECRET_KEY,
    mode: env.MODE,
  });
  if (!checkoutHost(session.url)) throw new ApiError(502, 'invalid_checkout', 'The payment provider returned an unexpected URL.');
  const attached = await store.attachCheckout(actor.organizationId, actor.id, {
    orderId,
    sessionId: session.id,
    mode: env.MODE,
    url: session.url,
  });
  if (!checkoutHost(attached?.url) || attached.mode !== env.MODE || attached.sessionId !== session.id ||
      attached.order?.status !== 'pending_payment') {
    throw new ApiError(409, 'checkout_unavailable', 'The order can no longer be paid.');
  }
  return json({ url: attached.url });
}

async function stripeWebhook(request, env, store) {
  if (!/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET ?? '')) {
    throw new ApiError(503, 'payments_unavailable', 'Payment processing is not configured.');
  }
  const event = await verifyStripeWebhook({
    rawBody: await readBytes(request, 256 * 1024),
    signature: request.headers.get('Stripe-Signature'),
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    mode: env.MODE,
  });
  if (!event) return json({ received: true });
  const result = await store.applyPayment(event);
  if (result.outcome === 'retry') {
    throw new ApiError(503, 'payment_retry', 'The payment event will be retried.');
  }
  return json({ received: true });
}

async function sandboxHandoff(request, env, store, orderId) {
  const actor = requireActor(await getHumanSession(request, env), isBuyer);
  const order = await store.getOrder(actor.organizationId, orderId, { includeHandoff: true });
  if (!order || order.status !== 'delivered' || order.handoffUrl !== env.APP_ORIGIN + '/sandbox-handoff/' + orderId) {
    throw new ApiError(404, 'handoff_not_found', 'This sandbox handoff is unavailable.');
  }
  return json({ mode: 'test', orderId, sku: order.sku, status: 'delivered', physicalAccessEnabled: false });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '') || '/';
  const method = request.method;
  if (!env.DB || !['test', 'live'].includes(env.MODE) || !env.APP_ORIGIN ||
      !/^https:\/\/[a-z0-9.-]+$/.test(env.APP_ORIGIN) || url.origin !== env.APP_ORIGIN) {
    throw new ApiError(503, 'environment_unavailable', 'This ordering endpoint is not configured.');
  }
  if (method === 'GET' && path === '/health') {
    await env.DB.prepare('SELECT id FROM order_organizations LIMIT 1').first();
    return json({ healthy: true, mode: env.MODE, orderingEnabled: isOrderingEnabled(env) });
  }
  if (method === 'GET' && path === '/') return new Response(null, { status: 302, headers: { Location: '/console' } });
  if (method === 'GET' && path === '/auth/login') return signIn(request, env);
  if (method === 'POST' && path === '/auth/logout') {
    verifyOrigin(request, url.origin);
    return signOut(request, env);
  }
  if (method === 'GET') {
    const page = renderUi(request);
    if (page) return page;
  }

  const store = createStore(env.DB);
  const sandboxDevice = /^\/sandbox-handoff\/([A-Za-z0-9_-]{1,80})$/.exec(path);
  if (method === 'GET' && env.MODE === 'test' && sandboxDevice) {
    return sandboxHandoff(request, env, store, sandboxDevice[1]);
  }
  if (method === 'POST' && path === '/webhooks/stripe') return stripeWebhook(request, env, store);
  if (!path.startsWith('/api/v1/')) throw new ApiError(404, 'not_found', 'This endpoint was not found.');

  const actor = await getActor(request, env, store);
  if (actor?.kind === 'human' && method !== 'GET') verifyOrigin(request, url.origin);
  if (method === 'GET' && path === '/api/v1/session') {
    const { role, organizationId, email } = requireActor(actor, a => a.kind === 'human');
    return json({ session: { role, organizationId, email }, mode: env.MODE, orderingEnabled: isOrderingEnabled(env) });
  }
  if (method === 'GET' && path === '/api/v1/catalog') {
    requireActor(actor, a => canOperate(a, 'catalog:read', true));
    return json({ items: await store.catalog(), mode: env.MODE, orderingEnabled: isOrderingEnabled(env) });
  }
  if (method === 'POST' && path === '/api/v1/quotes') {
    requireActor(actor, a => canOperate(a, 'quotes:write'));
    requireOrdering(env);
    await limitWrite(env, actor);
    return json({ quote: await store.createQuote(actor.organizationId, actor.id, await readJson(request)) }, 201);
  }
  if (method === 'POST' && path === '/api/v1/orders') {
    requireActor(actor, a => canOperate(a, 'orders:write'));
    requireOrdering(env);
    await limitWrite(env, actor);
    const idempotencyKey = request.headers.get('Idempotency-Key');
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey ?? '')) {
      throw new ApiError(400, 'idempotency_key_required', 'Supply a valid Idempotency-Key header.');
    }
    const { quoteId } = await readJson(request);
    const { order, created } = await store.createOrder(actor.organizationId, actor.id, { quoteId, idempotencyKey });
    return json({ order }, created ? 201 : 200);
  }
  if (method === 'GET' && path === '/api/v1/orders') {
    requireActor(actor, a => canOperate(a, 'orders:read', true));
    const orders = isOperator(actor) ? await store.listOperatorOrders()
      : await store.listOrders(actor.organizationId, { includeHandoff: isBuyer(actor) });
    return json({ orders });
  }
  if (path === '/api/v1/keys') {
    requireActor(actor, isBuyer);
    if (method === 'GET') return json({ keys: await store.listKeys(actor.organizationId) });
    if (method === 'POST') {
      await limitWrite(env, actor);
      return json(await store.createKey(actor.organizationId, actor.id, await readJson(request)), 201);
    }
  }
  const key = /^\/api\/v1\/keys\/([A-Za-z0-9_-]{1,80})$/.exec(path);
  if (key && method === 'DELETE') {
    requireActor(actor, isBuyer);
    await store.revokeKey(actor.organizationId, actor.id, key[1]);
    return new Response(null, { status: 204 });
  }
  if (method === 'GET' && path === '/api/v1/inventory') {
    requireActor(actor, isOperator);
    return json({ machines: await store.listInventory() });
  }
  if (method === 'GET' && path === '/api/v1/payment-reviews') {
    requireActor(actor, isOperator);
    return json({ reviews: await store.listPaymentReviews() });
  }

  const order = /^\/api\/v1\/orders\/([A-Za-z0-9_-]{1,80})(?:\/(checkout|deliver))?$/.exec(path);
  if (order) {
    const [, orderId, action] = order;
    if (method === 'GET' && !action) {
      requireActor(actor, a => canOperate(a, 'orders:read', true));
      const data = isOperator(actor) ? await store.getOperatorOrder(orderId)
        : await store.getOrder(actor.organizationId, orderId, { includeHandoff: isBuyer(actor) });
      if (!data) throw new ApiError(404, 'order_not_found', 'The order was not found.');
      return json({ order: data });
    }
    if (method === 'POST' && action === 'checkout') {
      requireActor(actor, isBuyer);
      return startCheckout({ env, store, actor, orderId });
    }
    if (method === 'POST' && action === 'deliver') {
      requireActor(actor, isOperator);
      const input = deliveryInput(await readJson(request), env);
      return json({ order: await store.deliver(actor.id, { ...input, orderId }) });
    }
  }
  throw new ApiError(404, 'not_found', 'This endpoint was not found.');
}

export default {
  async fetch(request, env) {
    const requestId = crypto.randomUUID();
    try {
      return secure(await route(request, env), requestId);
    } catch (error) {
      if (error instanceof ApiError || error instanceof AccessError ||
          error instanceof StoreError || error instanceof PaymentError) {
        return secure(json({ error: { code: error.code, message: error.message } }, error.status), requestId);
      }
      console.error('Unhandled orders service error', requestId, error?.name);
      return secure(json({ error: { code: 'internal_error', message: 'The order service could not complete this request.' } }, 500), requestId);
    }
  },
};
