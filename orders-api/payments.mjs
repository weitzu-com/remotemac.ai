const STRIPE_CHECKOUT_API = 'https://api.stripe.com/v1/checkout/sessions';
const STRIPE_API_VERSION = '2026-11-18.endive';
const MIN_STRIPE_SESSION_SECONDS = 30 * 60;
const MAX_STRIPE_SESSION_SECONDS = 24 * 60 * 60;
const INVENTORY_RELEASE_BUFFER_SECONDS = 60;
const REQUEST_BUFFER_SECONDS = 60;
const MAX_SIGNATURE_AGE_SECONDS = 5 * 60;
const MAX_WEBHOOK_BYTES = 1024 * 1024;
const MIN_USD_CENTS = 50;
const MAX_USD_CENTS = 99_999_999;
const identifier = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/;
const eventIdentifier = /^evt_[A-Za-z0-9_]{1,200}$/;
const encoder = new TextEncoder();

export class PaymentError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.status = status;
  }
}

function invalidSignature() {
  return new PaymentError('invalid_stripe_signature', 'Invalid webhook signature.', 400);
}

function invalidBody() {
  return new PaymentError('invalid_stripe_payload', 'Invalid webhook payload.', 400);
}

function liveMode(mode) {
  if (mode !== 'test' && mode !== 'live') {
    throw new PaymentError('payments_unavailable', 'Payment environment is not configured.', 503);
  }
  return mode === 'live';
}

export function stripeCredentialMatchesMode(value, mode) {
  if (typeof value !== 'string') return false;
  if (mode === 'test') return /^(?:sk|rk|rkcs)_test_[A-Za-z0-9_]+$/.test(value);
  return mode === 'live' && /^(?:sk|rk)_live_[A-Za-z0-9_]+$/.test(value);
}

function isSessionId(id, mode) {
  return typeof id === 'string' && id.length <= 220 &&
    id.startsWith(`cs_${mode}_`) && identifier.test(id.slice(`cs_${mode}_`.length));
}

function isAmount(amount) {
  return Number.isSafeInteger(amount) && amount >= MIN_USD_CENTS && amount <= MAX_USD_CENTS;
}

function asMillis(value) {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  return typeof value === 'string' ? Date.parse(value) : NaN;
}

function checkoutReturnUrl(origin, mode, orderId) {
  let publicOrigin;
  try {
    publicOrigin = new URL(origin);
  } catch {
    throw new PaymentError('payments_unavailable', 'Checkout origin is not configured.', 503);
  }
  const localTest = mode === 'test' && publicOrigin.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(publicOrigin.hostname);
  if ((!localTest && publicOrigin.protocol !== 'https:') || publicOrigin.username || publicOrigin.password ||
    publicOrigin.pathname !== '/' || publicOrigin.search || publicOrigin.hash) {
    throw new PaymentError('payments_unavailable', 'Checkout origin is not configured.', 503);
  }
  const returnUrl = new URL('/checkout/', publicOrigin);
  returnUrl.searchParams.set('order', orderId);
  return returnUrl.toString();
}

function hostedStripeUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.origin === 'https://checkout.stripe.com' && !url.username && !url.password) return url.href;
  } catch {
    return null;
  }
  return null;
}

/** Create a one-time Stripe Checkout session for an existing inventory hold. */
export async function createHostedCheckout({ order, origin, stripeSecretKey, mode, now = Date.now(), fetchImpl = fetch }) {
  const expectedLive = liveMode(mode);
  if (!stripeCredentialMatchesMode(stripeSecretKey, mode)) {
    throw new PaymentError('payments_unavailable', 'Payment credentials are not configured for this environment.', 503);
  }
  if (typeof order?.id !== 'string' || !identifier.test(order.id) ||
    typeof order.organizationId !== 'string' || !identifier.test(order.organizationId) ||
    typeof order.currency !== 'string' || order.currency.toLowerCase() !== 'usd' || !isAmount(order.totalCents)) {
    throw new PaymentError('invalid_checkout_order', 'Order details cannot be used for checkout.', 422);
  }
  const currentSeconds = Math.floor(asMillis(now) / 1000);
  // Calculate this from the persisted hold, so a network retry sends the same expiry and body.
  const expiresSeconds = Math.floor(asMillis(order.expiresAt) / 1000) - INVENTORY_RELEASE_BUFFER_SECONDS;
  const checkoutWindow = expiresSeconds - currentSeconds;
  if (!Number.isSafeInteger(expiresSeconds) || !Number.isSafeInteger(currentSeconds) ||
    checkoutWindow < MIN_STRIPE_SESSION_SECONDS + REQUEST_BUFFER_SECONDS || checkoutWindow > MAX_STRIPE_SESSION_SECONDS) {
    throw new PaymentError('checkout_window_closed', 'This inventory reservation cannot start a payment session.', 409);
  }

  const returnUrl = checkoutReturnUrl(origin, mode, order.id);
  const body = new URLSearchParams({
    mode: 'payment',
    'allowed_payment_method_types[0]': 'card',
    'adaptive_pricing[enabled]': 'false',
    allow_promotion_codes: 'false',
    client_reference_id: order.id,
    'metadata[order_id]': order.id,
    'metadata[organization_id]': order.organizationId,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(order.totalCents),
    'line_items[0][price_data][product_data][name]': 'remotemac.ai dedicated Mac rental',
    expires_at: String(expiresSeconds),
    success_url: returnUrl,
    cancel_url: returnUrl,
  });
  let session;
  try {
    const response = await fetchImpl(STRIPE_CHECKOUT_API, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Stripe-Version': STRIPE_API_VERSION,
        // This request schema differs from the original Checkout parameters.
        'Idempotency-Key': `remotemac-checkout-v2-${mode}-${order.id}`,
      },
      body,
    });
    if (!response.ok) throw new Error('Stripe returned an unsuccessful status.');
    session = await response.json();
  } catch {
    throw new PaymentError('stripe_checkout_unavailable', 'Unable to start the payment session. Retry shortly.', 502);
  }
  const url = hostedStripeUrl(session?.url);
  if (!url || !isSessionId(session?.id, mode) || session.object !== 'checkout.session' ||
    session.livemode !== expectedLive || session.mode !== 'payment' || session.status !== 'open' ||
    session.amount_total !== order.totalCents || session.currency !== 'usd' || session.expires_at !== expiresSeconds ||
    session.client_reference_id !== order.id || session.metadata?.order_id !== order.id ||
    session.metadata?.organization_id !== order.organizationId) {
    throw new PaymentError('stripe_checkout_mismatch', 'Payment session did not match the order.', 502);
  }
  return { id: session.id, url, expiresAt: new Date(expiresSeconds * 1000).toISOString() };
}

function webhookBytes(rawBody) {
  if (typeof rawBody === 'string') {
    if (rawBody.length > MAX_WEBHOOK_BYTES) throw invalidBody();
    return encoder.encode(rawBody);
  }
  if (rawBody instanceof Uint8Array) return rawBody;
  if (rawBody instanceof ArrayBuffer) return new Uint8Array(rawBody);
  throw invalidBody();
}

function parseSignature(signature) {
  if (typeof signature !== 'string' || signature.length > 8192) throw invalidSignature();
  let timestamp;
  const digests = [];
  for (const part of signature.split(',')) {
    const [scheme, value, extra] = part.trim().split('=');
    if (scheme === 't') {
      if (timestamp !== undefined || extra !== undefined || !/^\d{1,12}$/.test(value ?? '')) throw invalidSignature();
      timestamp = value;
    }
    if (scheme === 'v1' && extra === undefined && /^[a-f0-9]{64}$/i.test(value ?? '')) {
      digests.push(Uint8Array.from(value.match(/.{2}/g), (byte) => Number.parseInt(byte, 16)));
    }
  }
  if (!timestamp || Number(timestamp) < 1 || digests.length < 1 || digests.length > 10) throw invalidSignature();
  return { timestamp, digests };
}

/** Verify exact Stripe-signed bytes before parsing and normalizing a paid event. */
export async function verifyStripeWebhook({ rawBody, signature, webhookSecret, mode, now = Date.now() }) {
  const expectedLive = liveMode(mode);
  if (typeof webhookSecret !== 'string' || !/^whsec_[A-Za-z0-9_-]+$/.test(webhookSecret)) {
    throw new PaymentError('payments_unavailable', 'Webhook signing is not configured.', 503);
  }
  const bytes = webhookBytes(rawBody);
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_WEBHOOK_BYTES) throw invalidBody();
  const { timestamp, digests } = parseSignature(signature);
  const currentSeconds = Math.floor(asMillis(now) / 1000);
  if (!Number.isSafeInteger(currentSeconds) || Math.abs(currentSeconds - Number(timestamp)) > MAX_SIGNATURE_AGE_SECONDS) {
    throw invalidSignature();
  }
  const prefix = encoder.encode(`${timestamp}.`);
  const signedBytes = new Uint8Array(prefix.byteLength + bytes.byteLength);
  signedBytes.set(prefix);
  signedBytes.set(bytes, prefix.byteLength);
  const key = await crypto.subtle.importKey('raw', encoder.encode(webhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const matches = await Promise.all(digests.map((digest) => crypto.subtle.verify('HMAC', key, digest, signedBytes)));
  if (!matches.some(Boolean)) throw invalidSignature();

  let event;
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw invalidBody();
  }
  if (event?.object !== 'event' || typeof event.type !== 'string') throw invalidBody();
  if (event.type !== 'checkout.session.completed' || event.livemode !== expectedLive) return null;
  const session = event.data?.object;
  const orderId = session?.metadata?.order_id;
  const organizationId = session?.metadata?.organization_id;
  if (session?.object !== 'checkout.session' || session.livemode !== expectedLive ||
    session.mode !== 'payment' || session.status !== 'complete' || session.payment_status !== 'paid' ||
    typeof orderId !== 'string' || !identifier.test(orderId) ||
    typeof organizationId !== 'string' || !identifier.test(organizationId) || session.client_reference_id !== orderId) return null;
  if (typeof event.id !== 'string' || !eventIdentifier.test(event.id) || !isSessionId(session.id, mode) ||
    !isAmount(session.amount_total) || session.currency !== 'usd' || !Number.isSafeInteger(event.created) ||
    event.created < 1 || event.created > Number(timestamp) + MAX_SIGNATURE_AGE_SECONDS) throw invalidBody();
  return {
    eventId: event.id,
    orderId,
    organizationId,
    sessionId: session.id,
    mode,
    amountCents: session.amount_total,
    currency: 'USD',
    paidAt: event.created * 1000,
  };
}
