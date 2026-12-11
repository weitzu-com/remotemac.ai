import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createStore, HOLD_MS, LEASE_MS } from './core.mjs';

// SQLite wrapper for D1's prepared statements and atomic ordered batch contract.
function binding(sqlite) {
  function prepare(sql) {
    const statement = sqlite.prepare(sql);
    const parameterIndexes = [...sql.matchAll(/\?(\d+)/gu)].map((match) => Number(match[1]));
    const paramCount = Math.max(0, ...parameterIndexes);
    function make(values) {
      const parameters = Object.fromEntries([...new Set(parameterIndexes)].map((n) => [`?${n}`, values[n - 1]]));
      function call(method) { return paramCount ? statement[method](parameters) : statement[method](); }
      return {
        sql,
        bind: (...args) => make(args),
        first: async () => call('get') ?? null,
        all: async () => ({ results: call('all').map((row) => ({ ...row })) }),
        run: async () => ({ meta: { changes: call('run').changes } }),
        execute() {
          return /^\s*SELECT\b/u.test(sql) ? { results: call('all').map((row) => ({ ...row })) }
            : { meta: { changes: call('run').changes }, results: [] };
        },
      };
    }
    return make([]);
  }
  return {
    prepare,
    async batch(queries) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = queries.map((query) => query.execute());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('./migrations/0001_orders.sql', import.meta.url), 'utf8'));
  let at = 1_800_000_000_123;
  const store = createStore(binding(sqlite), { now: () => at });
  function seed() {
    sqlite.exec(`INSERT INTO commerce_catalog(sku,region,model,memory_gb,storage_gb,monthly_price_cents,enabled)
      VALUES ('us-m4','us','M4',16,256,12900,1),('kr-m1','kr','M1',8,256,9900,0);
      INSERT INTO commerce_machines(id,sku) VALUES ('unit-1','us-m4'),('unit-kr','kr-m1');`);
  }
  async function createOrder() {
    const quote = await store.createQuote('org-a', 'buyer-a', { sku: 'us-m4', quantity: 1 });
    const { order } = await store.createOrder('org-a', 'buyer-a', { quoteId: quote.id, idempotencyKey: 'first' });
    return order;
  }
  const setupCheckout = (orderId) => store.attachCheckout('org-a', 'buyer-a', {
    orderId, sessionId: 'cs_test_example', mode: 'test', url: 'https://checkout.stripe.com/c/pay/example',
  });
  const pay = (orderId, fields = {}) => store.applyPayment({
    eventId: 'evt_example', orderId, organizationId: 'org-a', sessionId: 'cs_test_example', mode: 'test', amountCents: 12900,
    currency: 'usd', paidAt: at, ...fields,
  });
  return { store, sqlite, seed, createOrder, setupCheckout, pay, advance: (millis) => { at += millis; } };
}

const code = (value) => (error) => error.code === value;

test('catalog requires explicitly enabled inventory and bearer key values are never persisted', async (t) => {
  const { store, sqlite, seed } = fixture(t);
  assert.deepEqual(await store.catalog(), []);
  seed();
  assert.deepEqual(await store.catalog(), [{
    sku: 'us-m4', region: 'us', model: 'M4', memoryGb: 16, storageGb: 256, monthlyPriceCents: 12900,
    currency: 'USD', available: 1,
  }]);
  const { key, token } = await store.createKey('org-a', 'buyer-a', { name: 'agent', scopes: ['orders:read'] });
  assert.equal(sqlite.prepare('SELECT token_hash FROM commerce_keys WHERE id=?').get(key.id).token_hash.length, 64);
  assert.notEqual(sqlite.prepare('SELECT token_hash FROM commerce_keys WHERE id=?').get(key.id).token_hash, token);
  assert.deepEqual(await store.authenticateKey(token), { id: key.id, organizationId: 'org-a', scopes: ['orders:read'] });
  assert.deepEqual(await store.listKeys('org-b'), []);
  await assert.rejects(store.revokeKey('org-b', 'buyer-b', key.id), code('key_not_found'));
  await store.revokeKey('org-a', 'buyer-a', key.id);
  assert.equal(await store.authenticateKey(token), null);
});

test('a parallel order race allocates the last unit once and an expired hold releases it', async (t) => {
  const { store, seed, advance } = fixture(t);
  seed();
  const alpha = await store.createQuote('org-a', 'buyer-a', { sku: 'us-m4', quantity: 1 });
  const bravo = await store.createQuote('org-b', 'buyer-b', { sku: 'us-m4', quantity: 1 });
  await assert.rejects(store.createOrder('org-b', 'buyer-b', { quoteId: alpha.id, idempotencyKey: 'other' }), code('quote_not_found'));
  await assert.rejects(store.createOrder('org-b', 'buyer-b', { quoteId: 'unknown', idempotencyKey: 'other' }), code('quote_not_found'));
  const [first, second] = await Promise.allSettled([
    store.createOrder('org-a', 'buyer-a', { quoteId: alpha.id, idempotencyKey: 'first' }),
    store.createOrder('org-b', 'buyer-b', { quoteId: bravo.id, idempotencyKey: 'first' }),
  ]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(second.reason.code, 'out_of_stock');
  const orderId = first.value.order.id;
  assert.equal(await store.listOrders('org-b').then((orders) => orders.length), 0);
  await assert.rejects(store.getOrder('org-b', orderId), code('order_not_found'));
  const replay = await store.createOrder('org-a', 'buyer-a', { quoteId: alpha.id, idempotencyKey: 'first' });
  assert.equal(replay.created, false);
  assert.equal(replay.order.id, orderId);
  await assert.rejects(store.createOrder('org-a', 'buyer-a', { quoteId: bravo.id, idempotencyKey: 'first' }), code('idempotency_conflict'));
  advance(HOLD_MS);
  assert.equal((await store.catalog())[0].available, 1);
  assert.equal((await store.getOrder('org-a', orderId)).status, 'expired');
});

test('checkout webhooks can retry before session attachment, then become idempotent and allow private delivery', async (t) => {
  const { store, seed, createOrder, setupCheckout, pay, advance, sqlite } = fixture(t);
  seed();
  const order = await createOrder();
  assert.equal((await pay(order.id)).outcome, 'retry');
  const checkout = await setupCheckout(order.id);
  assert.deepEqual(await setupCheckout(order.id), checkout);
  assert.equal(checkout.url, 'https://checkout.stripe.com/c/pay/example');
  assert(!JSON.stringify(await store.getOrder('org-a', order.id)).includes('stripe.com'));
  assert.deepEqual(await pay(order.id), { outcome: 'applied', reason: 'verified' });
  assert.equal((await pay(order.id)).outcome, 'duplicate');
  assert.deepEqual(await pay(order.id, { eventId: 'evt_another' }), { outcome: 'duplicate', reason: 'already_paid' });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM commerce_audit WHERE action='payment.applied'").get().count, 1);
  const handoff = { orderId: order.id, handoffUrl: 'https://portal.remotemac.ai/access/order', handoffNote: 'Use your company login.' };
  assert.equal((await store.deliver('operator-a', handoff)).status, 'delivered');
  assert.equal((await store.deliver('operator-a', handoff)).status, 'delivered');
  assert.equal((await store.getOrder('org-a', order.id)).handoffUrl, undefined);
  assert.equal((await store.getOrder('org-a', order.id, { includeHandoff: true })).handoffUrl, handoff.handoffUrl);
  assert.equal((await store.listOperatorOrders())[0].checkoutState, 'created');
  await assert.rejects(store.resetMachine('operator-a', 'unit-1'), code('invalid_machine_state'));
  advance(LEASE_MS);
  assert.equal((await store.getOrder('org-a', order.id, { includeHandoff: true })).handoffUrl, undefined);
  assert.equal((await store.listInventory()).find((unit) => unit.id === 'unit-1').state, 'cleaning');
  assert.equal((await store.resetMachine('operator-a', 'unit-1')).state, 'available');
});

test('mismatched session and late verified payment cannot deliver or double-allocate', async (t) => {
  const { store, seed, createOrder, setupCheckout, pay, advance } = fixture(t);
  seed();
  const order = await createOrder();
  await setupCheckout(order.id);
  assert.deepEqual(await pay(order.id, { sessionId: 'cs_test_notthisone' }), { outcome: 'quarantined', reason: 'session_mismatch' });
  assert.equal((await store.getOrder('org-a', order.id)).status, 'pending_payment');
  advance(HOLD_MS);
  const laterQuote = await store.createQuote('org-b', 'buyer-b', { sku: 'us-m4', quantity: 1 });
  const later = (await store.createOrder('org-b', 'buyer-b', { quoteId: laterQuote.id, idempotencyKey: 'second' })).order;
  assert.deepEqual(await pay(order.id, { eventId: 'evt_later' }), { outcome: 'quarantined', reason: 'late_payment' });
  assert.equal((await store.getOrder('org-a', order.id)).status, 'payment_review');
  assert.equal((await store.getOperatorOrder(order.id)).status, 'payment_review');
  assert.equal((await store.listInventory()).find((unit) => unit.id === 'unit-1').orderId, later.id);
  await assert.rejects(store.deliver('operator-a', { orderId: order.id, handoffNote: 'Approved' }), code('delivery_conflict'));
});

test('signed payment metadata for another organization is auditable without changing the order or hold', async (t) => {
  const { store, seed, createOrder, setupCheckout, pay } = fixture(t);
  seed();
  const order = await createOrder();
  await setupCheckout(order.id);
  await assert.rejects(pay(order.id, { organizationId: undefined }), code('invalid_payment_event'));
  const mismatch = await pay(order.id, { eventId: 'evt_wrong_org', organizationId: 'org-b' });
  assert.deepEqual(mismatch, { outcome: 'quarantined', reason: 'organization_mismatch' });
  assert.equal((await store.getOrder('org-a', order.id)).status, 'pending_payment');
  assert.equal((await store.listInventory()).find((unit) => unit.id === 'unit-1').orderId, order.id);
  const [review] = await store.listPaymentReviews();
  assert.equal(review.eventId, 'evt_wrong_org');
  assert.equal(review.organizationId, 'org-b');
  assert.equal(review.matchedOrganizationId, 'org-a');
  assert.equal(review.reason, 'organization_mismatch');
  assert(!JSON.stringify(review).includes('cs_test_example'));
  assert.deepEqual(await pay(order.id), { outcome: 'applied', reason: 'verified' });
});
