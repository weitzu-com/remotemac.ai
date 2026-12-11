import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createHostedCheckout, verifyStripeWebhook } from './payments.mjs';

const NOW = Date.parse('2026-11-27T16:15:00Z');
const CHECKOUT_ID = 'cs_test_checkout123';
const API_ORIGIN = 'https://api.remotemac.ai';
const WEBHOOK_SECRET = 'whsec_mockSignatureOnly';
const PRIVATE_KEY = 'sk_test_mockForTestsOnly';
const order = {
  id: 'ord_99aac0',
  organizationId: 'org_1233',
  currency: 'USD',
  totalCents: 25_800,
  expiresAt: new Date(NOW + 45 * 60 * 1000).toISOString(),
};

function validCheckoutProviderBody(expiresAt) {
  return {
    object: 'checkout.session',
    id: CHECKOUT_ID,
    url: `https://checkout.stripe.com/c/pay/${CHECKOUT_ID}#opaque`,
    livemode: false,
    mode: 'payment',
    status: 'open',
    amount_total: order.totalCents,
    currency: 'usd',
    expires_at: expiresAt,
    client_reference_id: order.id,
    metadata: { order_id: order.id, organization_id: order.organizationId },
  };
}

function paidCheckoutEvent() {
  return {
    object: 'event',
    id: 'evt_test_1234',
    type: 'checkout.session.completed',
    livemode: false,
    created: NOW / 1000 - 8,
    data: { object: { ...validCheckoutProviderBody(NOW / 1000 + 2400), payment_status: 'paid', status: 'complete' } },
  };
}

function sign(raw, timestamp = NOW / 1000) {
  const digest = createHmac('sha256', WEBHOOK_SECRET).update(`${timestamp}.`).update(raw).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

test('creates a deterministic one-time Stripe checkout with fixed return target and no buyer data', async () => {
  const requests = [];
  const opts = { order, origin: API_ORIGIN, stripeSecretKey: PRIVATE_KEY, mode: 'test', now: NOW };
  const fetchImpl = async (url, options) => {
    requests.push({ url, ...options });
    return Response.json(validCheckoutProviderBody(Number(options.body.get('expires_at'))));
  };
  const checkout = await createHostedCheckout({ ...opts, fetchImpl, email: 'buyer-1@example.com' });
  await createHostedCheckout({ ...opts, now: NOW + 30_000, fetchImpl, email: 'buyer-2@example.com' });
  assert.deepEqual(checkout, {
    id: CHECKOUT_ID,
    url: `https://checkout.stripe.com/c/pay/${CHECKOUT_ID}#opaque`,
    expiresAt: new Date(NOW + 44 * 60 * 1000).toISOString(),
  });
  const request = requests[0];
  assert.equal(request.url, 'https://api.stripe.com/v1/checkout/sessions');
  assert.equal(request.method, 'POST');
  assert.equal(request.redirect, 'manual');
  assert.match(request.headers['Stripe-Version'], /^2026-\d{2}-\d{2}\./);
  assert.equal(request.headers.Authorization, `Bearer ${PRIVATE_KEY}`);
  assert.equal(request.headers['Idempotency-Key'], requests[1].headers['Idempotency-Key']);
  assert.equal(request.body.toString(), requests[1].body.toString());
  assert.equal(request.body.get('customer_email'), null);
  assert.equal(request.body.get('mode'), 'payment');
  assert.equal(request.body.get('allowed_payment_method_types[0]'), 'card');
  assert.equal(request.body.get('metadata[order_id]'), order.id);
  assert.equal(request.body.get('metadata[organization_id]'), order.organizationId);
  assert.equal(request.body.get('line_items[0][price_data][unit_amount]'), String(order.totalCents));
  assert.equal(request.body.get('line_items[0][quantity]'), '1');
  assert.equal(request.body.get('success_url'), `${API_ORIGIN}/checkout/?order=${order.id}`);
  assert.equal(request.body.get('cancel_url'), request.body.get('success_url'));
});

test('blocks environment mismatch, invalid pricing, and sessions too late for Stripe without calling Stripe', async () => {
  const opts = {
    order, origin: API_ORIGIN, stripeSecretKey: PRIVATE_KEY, mode: 'test', now: NOW,
    fetchImpl: () => assert.fail('Stripe must not be called'),
  };
  await assert.rejects(createHostedCheckout({ ...opts, mode: 'live' }), { code: 'payments_unavailable', status: 503 });
  await assert.rejects(createHostedCheckout({ ...opts, order: { ...order, totalCents: 0.50 } }), { code: 'invalid_checkout_order', status: 422 });
  await assert.rejects(createHostedCheckout({ ...opts, now: NOW + 14 * 60 * 1000 }), { code: 'checkout_window_closed', status: 409 });
  await assert.rejects(createHostedCheckout({ ...opts, origin: 'https://example.com/root' }), { code: 'payments_unavailable', status: 503 });
});

test('rejects wrong Stripe amounts and redirect origins, and keeps provider errors out of return values', async () => {
  const opts = { order, origin: API_ORIGIN, stripeSecretKey: PRIVATE_KEY, mode: 'test', now: NOW };
  const mutateStripeResponse = (fields) => async (_, { body }) => Response.json({
    ...validCheckoutProviderBody(Number(body.get('expires_at'))),
    ...fields,
  });
  await assert.rejects(createHostedCheckout({ ...opts, fetchImpl: mutateStripeResponse({ amount_total: 1 }) }), { code: 'stripe_checkout_mismatch', status: 502 });
  await assert.rejects(createHostedCheckout({ ...opts, fetchImpl: mutateStripeResponse({ url: 'https://checkout.stripe.com.attacker.example/' }) }), { code: 'stripe_checkout_mismatch', status: 502 });
  const fetchImpl = async () => Response.json({ error: { message: 'private upstream information' } }, { status: 400 });
  await assert.rejects(createHostedCheckout({ ...opts, fetchImpl }), (error) => error.code === 'stripe_checkout_unavailable' && !/private upstream/.test(error.message));
});

test('verifies raw Stripe signature bytes and returns the paid event timestamp in milliseconds', async () => {
  const event = paidCheckoutEvent();
  const rawBody = Buffer.from(`${JSON.stringify(event, null, 2)}\n`);
  const signature = `${sign(rawBody)},v1=${'0'.repeat(64)},v0=ignored`;
  const result = await verifyStripeWebhook({ rawBody, signature, webhookSecret: WEBHOOK_SECRET, mode: 'test', now: NOW });
  assert.deepEqual(result, {
    eventId: 'evt_test_1234',
    orderId: order.id,
    organizationId: order.organizationId,
    sessionId: CHECKOUT_ID,
    mode: 'test',
    amountCents: order.totalCents,
    currency: 'USD',
    paidAt: event.created * 1000,
  });
});

test('rejects altered, stale, too-far-ahead, forged, and malformed webhook data', async () => {
  const original = JSON.stringify(paidCheckoutEvent());
  const opts = { rawBody: original, signature: sign(original), webhookSecret: WEBHOOK_SECRET, mode: 'test', now: NOW };
  await assert.rejects(verifyStripeWebhook({ ...opts, rawBody: `${original}\n` }), { code: 'invalid_stripe_signature', status: 400 });
  await assert.rejects(verifyStripeWebhook({ ...opts, signature: sign(original, NOW / 1000 - 301) }), { code: 'invalid_stripe_signature', status: 400 });
  await assert.rejects(verifyStripeWebhook({ ...opts, signature: sign(original, NOW / 1000 + 301) }), { code: 'invalid_stripe_signature', status: 400 });
  await assert.rejects(verifyStripeWebhook({ ...opts, signature: `t=${NOW / 1000},v1=${'0'.repeat(64)}` }), { code: 'invalid_stripe_signature', status: 400 });
  const invalidJson = '{';
  await assert.rejects(verifyStripeWebhook({ ...opts, rawBody: invalidJson, signature: sign(invalidJson) }), { code: 'invalid_stripe_payload', status: 400 });
});

test('ignores authentic events for unpaid, unrelated, mismatched order references or wrong modes', async () => {
  const verify = async (event, mode = 'test') => {
    const rawBody = JSON.stringify(event);
    return verifyStripeWebhook({ rawBody, signature: sign(rawBody), webhookSecret: WEBHOOK_SECRET, mode, now: NOW });
  };
  const unpaid = paidCheckoutEvent();
  unpaid.data.object.payment_status = 'unpaid';
  assert.equal(await verify(unpaid), null);
  assert.equal(await verify({ ...paidCheckoutEvent(), type: 'checkout.session.expired' }), null);
  assert.equal(await verify(paidCheckoutEvent(), 'live'), null);
  const unrelated = paidCheckoutEvent();
  unrelated.data.object.client_reference_id = 'ord_different';
  assert.equal(await verify(unrelated), null);
});
