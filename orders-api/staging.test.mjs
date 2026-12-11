import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Script } from 'node:vm';
import { Miniflare, Response as MiniflareResponse } from 'miniflare';

const appOrigin = 'https://orders-staging.remotemac.test';
const handoffOrigin = appOrigin;
const accessDomain = 'orders-example.cloudflareaccess.com';
const accessAudience = 'a'.repeat(64);
const stripeSecretKey = 'rkcs_test_stagingFixtureOnly';
const webhookSecret = 'whsec_stagingFixtureOnly';
const organizations = [
  ['org-acme', 'Acme Test'], ['org-orbit', 'Orbit Test'], ['org-operations', 'Operations Test'],
];
const people = {
  buyer: ['buyer@acme.example', 'org-acme', 'buyer'],
  viewer: ['viewer@acme.example', 'org-acme', 'viewer'],
  otherBuyer: ['buyer@orbit.example', 'org-orbit', 'buyer'],
  operator: ['operator@internal.example', 'org-operations', 'operator'],
};
const configurations = [
  { sku: 'us-m4', region: 'us', model: 'M4', price: 12900, memory: 16, capacity: 1 },
  { sku: 'kr-m1', region: 'kr', model: 'M1', price: 8900, memory: 8, capacity: 2 },
];
const scopes = ['catalog:read', 'quotes:write', 'orders:write', 'orders:read'];
const orderPath = id => '/api/v1/orders/' + encodeURIComponent(id);

function makeIdentityProvider() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'local-access-test';
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  const asB64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  function jwt(email, overrides = {}) {
    const now = Math.floor(Date.now() / 1000);
    const header = asB64({ alg: 'RS256', kid, typ: 'JWT' });
    const body = asB64({
      email, sub: `fixture-${email}`, email_verified: true, type: 'app',
      iss: `https://${accessDomain}`, aud: [accessAudience], iat: now - 1, exp: now + 600,
      ...overrides,
    });
    const signed = `${header}.${body}`;
    return `${signed}.${sign('RSA-SHA256', Buffer.from(signed), privateKey).toString('base64url')}`;
  }
  return { jwt, jwk };
}

async function initializeDatabase(db) {
  const directory = new URL('./migrations/', import.meta.url);
  for (const name of (await readdir(directory)).filter(file => file.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(name, directory), 'utf-8');
    // The repository's migrations consist of simple SQL statements without compound triggers.
    await db.batch(sql.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => db.prepare(statement)));
  }
  await db.batch([
    ...organizations.map(([id, name]) => db.prepare('INSERT INTO order_organizations(id,name,active) VALUES (?,?,1)').bind(id, name)),
    ...Object.values(people).map(person => db.prepare('INSERT INTO order_members(email,organization_id,role,active) VALUES (?,?,?,1)').bind(...person)),
    ...configurations.flatMap(({ sku, region, model, price, memory, capacity }) => [
      db.prepare('INSERT INTO commerce_catalog(sku,region,model,memory_gb,storage_gb,monthly_price_cents,enabled) VALUES (?,?,?,?,256,?,1)')
        .bind(sku, region, model, memory, price),
      ...Array.from({ length: capacity }, (_, i) => db.prepare('INSERT INTO commerce_machines(id,sku) VALUES (?,?)').bind(`fixture-${sku}-${i}`, sku)),
    ]),
  ]);
}

function createFixture(identity) {
  const expectedOrders = new Map();
  const checkoutSessions = new Map();
  const externalRequests = [];
  const outboundErrors = [];
  async function outboundService(request) {
    const url = new URL(request.url);
    externalRequests.push(`${request.method} ${url.origin}${url.pathname}`);
    try {
      if (request.method === 'GET' && url.href === `https://${accessDomain}/cdn-cgi/access/certs`) {
        return MiniflareResponse.json({ keys: [identity.jwk] });
      }
      assert.equal(request.method, 'POST');
      assert.equal(url.href, 'https://api.stripe.com/v1/checkout/sessions');
      assert.equal(request.headers.get('Authorization'), 'Bearer ' + stripeSecretKey);
      assert.match(request.headers.get('Content-Type'), /^application\/x-www-form-urlencoded/);
      const form = new URLSearchParams(await request.text());
      const orderId = form.get('client_reference_id');
      const expected = expectedOrders.get(orderId);
      assert.ok(expected, 'checkout must correspond to a real test order');
      assert.equal(form.get('mode'), 'payment');
      assert.equal(form.get('allowed_payment_method_types[0]'), 'card');
      assert.equal(form.get('customer_email'), null);
      assert.equal(form.get('metadata[order_id]'), orderId);
      assert.equal(form.get('metadata[organization_id]'), expected.organizationId);
      assert.equal(form.get('line_items[0][price_data][currency]'), 'usd');
      assert.equal(Number(form.get('line_items[0][price_data][unit_amount]')), expected.totalCents);
      assert.equal(Number(form.get('line_items[0][quantity]')), 1);
      assert.equal(form.get('success_url'), `${appOrigin}/checkout/?order=${orderId}`);
      assert.equal(form.get('cancel_url'), form.get('success_url'));
      assert.equal(request.headers.get('Idempotency-Key'), 'remotemac-checkout-v2-test-' + orderId);
      const expiration = Number(form.get('expires_at'));
      assert.equal(expiration, Math.floor(Date.parse(expected.expiresAt) / 1000) - 60);
      assert.ok(expiration - Math.floor(Date.now() / 1000) >= 30 * 60);
      const sessionId = `cs_test_${expected.sku.replace('-', '_')}`;
      const session = {
        id: sessionId, object: 'checkout.session', livemode: false, status: 'open', mode: 'payment',
        url: `https://checkout.stripe.com/c/pay/${sessionId}#stagingfixture`,
        amount_total: expected.totalCents, currency: 'usd', expires_at: expiration,
        client_reference_id: orderId, metadata: { order_id: orderId, organization_id: expected.organizationId },
      };
      checkoutSessions.set(orderId, session);
      return MiniflareResponse.json(session);
    } catch (error) {
      outboundErrors.push(error);
      return new MiniflareResponse('Unexpected outbound request in staging test', { status: 500 });
    }
  }
  const mf = new Miniflare({
    modules: true,
    modulesRoot: fileURLToPath(new URL('.', import.meta.url)),
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    compatibilityDate: '2026-07-30',
    cf: false,
    outboundService,
    d1Databases: ['DB'],
    bindings: {
      MODE: 'test', ORDERING_ENABLED: 'true', APP_ORIGIN: appOrigin,
      HANDOFF_ORIGIN: handoffOrigin, ACCESS_TEAM_DOMAIN: accessDomain, ACCESS_AUDIENCE: accessAudience,
      STRIPE_SECRET_KEY: stripeSecretKey, STRIPE_WEBHOOK_SECRET: webhookSecret,
    },
  });
  return { mf, expectedOrders, checkoutSessions, externalRequests, outboundErrors };
}

function signStripeEvent(raw) {
  const now = Math.floor(Date.now() / 1000);
  const digest = createHmac('sha256', webhookSecret).update(`${now}.${raw}`).digest('hex');
  return `t=${now},v1=${digest}`;
}

test('the staging Worker serves a complete authenticated procurement flow for the confirmed fixtures', async (t) => {
  const identity = makeIdentityProvider();
  const fixture = createFixture(identity);
  const { mf, expectedOrders, checkoutSessions, externalRequests, outboundErrors } = fixture;
  t.after(async () => {
    await mf.dispose();
    assert.deepEqual(outboundErrors, []);
  });
  const db = await mf.getD1Database('DB');
  await initializeDatabase(db);

  async function request(path, { method = 'GET', cookie, token, body, raw, headers = {} } = {}) {
    const requestHeaders = new Headers(headers);
    if (cookie) requestHeaders.set('Cookie', cookie);
    if (cookie && method !== 'GET' && !requestHeaders.has('Origin')) requestHeaders.set('Origin', appOrigin);
    if (token) requestHeaders.set('Authorization', `Bearer ${token}`);
    if (body !== undefined || raw !== undefined) requestHeaders.set('Content-Type', 'application/json');
    const response = await mf.dispatchFetch(appOrigin + path, {
      method, headers: requestHeaders, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual',
    });
    const text = await response.text();
    const data = response.headers.get('Content-Type')?.includes('application/json') ? JSON.parse(text) : text;
    return { status: response.status, headers: response.headers, data };
  }

  async function json(path, status, options) {
    const response = await request(path, options);
    assert.equal(response.status, status, `${options?.method ?? 'GET'} ${path}: ${JSON.stringify(response.data)}; upstream calls: ${externalRequests.join(', ')}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return response.data;
  }

  async function signIn([email, organizationId, role]) {
    const login = await request('/auth/login?next=%2Fconsole', { headers: { 'Cf-Access-Jwt-Assertion': identity.jwt(email) } });
    assert.equal(login.status, 303, JSON.stringify(login.data));
    assert.equal(login.headers.get('Location'), '/console');
    const setCookie = login.headers.get('Set-Cookie');
    assert.match(setCookie, /^__Host-remotemac-orders=\S+; Path=\/; Secure; HttpOnly; SameSite=Lax;/);
    const cookie = setCookie.split(';', 1)[0];
    const { session } = await json('/api/v1/session', 200, { cookie });
    assert.deepEqual(session, { email, organizationId, role });
    return cookie;
  }

  async function reserve(sku, token, idempotencyKey) {
    const { quote } = await json('/api/v1/quotes', 201, { method: 'POST', token, body: { sku, quantity: 1 } });
    const request = { method: 'POST', token, body: { quoteId: quote.id }, headers: { 'Idempotency-Key': idempotencyKey } };
    const { order } = await json('/api/v1/orders', 201, request);
    assert.equal(order.sku, sku);
    assert.equal(order.totalCents, quote.totalCents);
    assert.equal(order.status, 'pending_payment');
    assert.equal(order.checkoutPath, `/checkout/?order=${order.id}`);
    assert.equal(Date.parse(order.expiresAt) - Date.parse(order.createdAt), 45 * 60 * 1000);
    assert.equal((await json('/api/v1/orders', 200, request)).order.id, order.id);
    return { order, quote };
  }

  const health = await json('/health', 200);
  assert.deepEqual(health, { healthy: true, mode: 'test', orderingEnabled: true });
  const checkoutUi = await request('/ui.js');
  assert.equal(checkoutUi.status, 200);
  assert.match(checkoutUi.headers.get('Content-Type'), /^text\/javascript/);
  assert.doesNotThrow(() => new Script(checkoutUi.data));
  await json('/api/v1/catalog', 401);
  await json('/auth/login', 401, { headers: { 'Cf-Access-Jwt-Assertion': identity.jwt(people.buyer[0], { aud: ['wrong-audience'] }) } });
  await json('/auth/login', 403, { headers: { 'Cf-Access-Jwt-Assertion': identity.jwt('unlisted@example.com') } });
  const buyer = await signIn(people.buyer);
  const viewer = await signIn(people.viewer);
  const otherBuyer = await signIn(people.otherBuyer);
  const operator = await signIn(people.operator);
  await json('/api/v1/keys', 403, { method: 'POST', cookie: viewer, body: { name: 'viewer key' } });
  await json('/api/v1/keys', 403, { method: 'POST', cookie: buyer, body: { name: 'wrong origin' }, headers: { Origin: 'https://foreign.example' } });
  const { key, token } = await json('/api/v1/keys', 201, { method: 'POST', cookie: buyer, body: { name: 'Staging Agent', scopes } });
  assert.deepEqual(key.scopes, scopes);
  assert.match(token, /^rmk_[A-Za-z0-9_-]{43}$/);
  const { token: catalogToken } = await json('/api/v1/keys', 201, { method: 'POST', cookie: buyer, body: { name: 'Read catalog', scopes: ['catalog:read'] } });
  await json('/api/v1/quotes', 403, { method: 'POST', token: catalogToken, body: { sku: 'us-m4', quantity: 1 } });
  const list = await json('/api/v1/keys', 200, { cookie: buyer });
  assert.ok(list.keys.some(row => row.id === key.id));
  assert.ok(!JSON.stringify(list).includes(token));
  const { items } = await json('/api/v1/catalog', 200, { token });
  assert.deepEqual(items.map(i => [i.sku, i.region, i.model, i.monthlyPriceCents, i.memoryGb, i.available]), configurations.map(c => [c.sku, c.region, c.model, c.price, c.memory, c.capacity]));

  await t.test('expired holds release stock and checkout remains blocked', async () => {
    const { order } = await reserve('kr-m1', token, 'expired-kr-hold');
    await db.prepare('UPDATE commerce_orders SET expires_at=? WHERE id=?').bind(Date.now() - 100, order.id).run();
    const catalog = await json('/api/v1/catalog', 200, { token });
    assert.equal(catalog.items.find(item => item.sku === 'kr-m1').available, 2);
    assert.equal((await json(orderPath(order.id), 200, { token })).order.status, 'expired');
    await json(orderPath(order.id) + '/checkout', 409, { method: 'POST', cookie: buyer });
    assert.equal(externalRequests.filter(r => r.startsWith('POST ')).length, 0);
  });

  for (const { sku, region, price, capacity } of configurations) {
    await t.test(`${region.toUpperCase()} ${sku}: key orders, buyer pays, authorized staff hands off`, async () => {
      const { order, quote } = await reserve(sku, token, `reserve-${sku}-idempotent`);
      expectedOrders.set(order.id, order);
      assert.equal(order.totalCents, price);
      const catalog = await json('/api/v1/catalog', 200, { token });
      assert.equal(catalog.items.find(item => item.sku === sku).available, capacity - 1);
      await json(orderPath(order.id), 404, { cookie: otherBuyer });
      await json('/api/v1/orders', 404, { method: 'POST', cookie: otherBuyer, headers: { 'Idempotency-Key': `other-${sku}` }, body: { quoteId: quote.id } });
      const { orders } = await json('/api/v1/orders', 200, { cookie: otherBuyer });
      assert.deepEqual(orders, []);

      const checkoutPath = orderPath(order.id) + '/checkout';
      const deliverPath = orderPath(order.id) + '/deliver';
      const handoffPath = '/sandbox-handoff/' + order.id;
      const handoffUrl = handoffOrigin + handoffPath;
      const handoffNote = `Fixture ready in ${region.toUpperCase()}`;
      await json(checkoutPath, 403, { method: 'POST', token });
      await json(checkoutPath, 403, { method: 'POST', cookie: viewer });
      await json(checkoutPath, 404, { method: 'POST', cookie: otherBuyer });
      await json(deliverPath, 403, { method: 'POST', token, body: { handoffUrl } });
      await json(deliverPath, 409, { method: 'POST', cookie: operator, body: { handoffUrl } });
      await json(handoffPath, 404, { cookie: buyer });

      const stripeCalls = externalRequests.filter(r => r.startsWith('POST ')).length;
      const { url } = await json(checkoutPath, 200, { method: 'POST', cookie: buyer });
      const stripeSession = checkoutSessions.get(order.id);
      assert.equal(url, stripeSession.url);
      assert.equal((await json(checkoutPath, 200, { method: 'POST', cookie: buyer })).url, url);
      assert.equal(externalRequests.filter(r => r.startsWith('POST ')).length, stripeCalls + 1);
      assert.ok(!JSON.stringify(await json(orderPath(order.id), 200, { token })).includes(url));

      const paid = {
        object: 'event', id: `evt_${region}_checkout_paid`, type: 'checkout.session.completed', livemode: false,
        created: Math.floor(Date.now() / 1000),
        data: { object: { ...stripeSession, status: 'complete', payment_status: 'paid' } },
      };
      const raw = JSON.stringify(paid, null, 2);
      const signature = signStripeEvent(raw);
      await json('/webhooks/stripe', 400, { method: 'POST', raw: raw + '\n', headers: { 'Stripe-Signature': signature } });
      assert.equal((await json(orderPath(order.id), 200, { token })).order.status, 'pending_payment');
      const eventCall = { method: 'POST', raw, headers: { 'Stripe-Signature': signature } };
      assert.deepEqual(await json('/webhooks/stripe', 200, eventCall), { received: true });
      assert.deepEqual(await json('/webhooks/stripe', 200, eventCall), { received: true });
      const paidOrder = (await json(orderPath(order.id), 200, { token })).order;
      assert.equal(paidOrder.status, 'paid');
      assert.equal(Date.parse(paidOrder.paidAt), paid.created * 1000);
      assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM commerce_payment_events WHERE id=?').bind(paid.id).first()).count, 1);
      await json(deliverPath, 403, { method: 'POST', cookie: buyer, body: { handoffUrl } });
      await json(deliverPath, 400, { method: 'POST', cookie: operator, body: { handoffUrl: 'https://foreign.example/hand-off' } });
      await json(deliverPath, 400, { method: 'POST', cookie: operator, body: { handoffUrl: handoffUrl + '?secret=value' } });
      assert.equal((await json(deliverPath, 200, { method: 'POST', cookie: operator, body: { handoffUrl, handoffNote } })).order.status, 'delivered');
      const buyerOrder = (await json(orderPath(order.id), 200, { cookie: buyer })).order;
      assert.equal(buyerOrder.handoffUrl, handoffUrl);
      assert.equal(buyerOrder.handoffNote, handoffNote);
      assert.equal(Date.parse(buyerOrder.dueBackAt) - Date.parse(buyerOrder.deliveredAt), 30 * 24 * 60 * 60 * 1000);
      assert.deepEqual(await json(handoffPath, 200, { cookie: buyer }), {
        mode: 'test', orderId: order.id, sku, status: 'delivered', physicalAccessEnabled: false,
      });
      await json(handoffPath, 404, { cookie: otherBuyer });
      await json(handoffPath, 401, { token });
      for (const login of [{ token }, { cookie: viewer }]) {
        const { order: masked } = await json(orderPath(order.id), 200, login);
        assert.equal(masked.status, 'delivered');
        assert.equal(Object.hasOwn(masked, 'handoffUrl'), false);
        assert.equal(Object.hasOwn(masked, 'handoffNote'), false);
      }
      const { machines } = await json('/api/v1/inventory', 200, { cookie: operator });
      const machine = machines.find(device => device.sku === sku);
      assert.equal(machine.state, 'in_use');
      assert.equal(machine.orderId, order.id);
    });
  }

  await json(`/api/v1/keys/${key.id}`, 404, { method: 'DELETE', cookie: otherBuyer });
  await json('/api/v1/catalog', 200, { token });
  await json(`/api/v1/keys/${key.id}`, 204, { method: 'DELETE', cookie: buyer });
  await json('/api/v1/catalog', 401, { token });
  await json('/api/v1/session', 401, { token });
  const logout = await request('/auth/logout', { method: 'POST', cookie: buyer });
  assert.equal(logout.status, 303);
  await json('/api/v1/session', 401, { cookie: buyer });

  assert.equal(externalRequests.filter(r => r === 'POST https://api.stripe.com/v1/checkout/sessions').length, 2);
  assert.equal(externalRequests.filter(r => r === `GET https://${accessDomain}/cdn-cgi/access/certs`).length, 1);
});
