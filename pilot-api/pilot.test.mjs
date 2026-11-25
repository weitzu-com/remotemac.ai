import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createPilotHandler } from './server.mjs';
import { createPilotStore } from './store.mjs';

const MINUTE = 60_000;

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'remotemac-pilot-'));
  const path = join(directory, 'pilot.sqlite');
  let timestamp = Date.UTC(2026, 10, 23);
  const now = () => timestamp;
  let store = createPilotStore(path, { now });
  let handler = createPilotHandler({ store });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  async function request(pathname, { method = 'GET', token, body, idem, origin, host = '127.0.0.1:3031' } = {}) {
    const headers = { host };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (idem) headers['idempotency-key'] = idem;
    if (origin) headers.origin = origin;
    const input = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
      method, headers, url: pathname, socket: { remoteAddress: '127.0.0.1' },
    });
    let json;
    const responseHeaders = new Map();
    const response = {
      setHeader(name, value) { responseHeaders.set(name, value); },
      end(body) { if (body !== undefined) json = JSON.parse(body); },
    };
    await handler(input, response);
    return { status: response.statusCode, json, headers: responseHeaders };
  }
  const ok = async (pathname, args, status = 200) => {
    const result = await request(pathname, args);
    assert.equal(result.status, status, JSON.stringify(result.json));
    return result.json;
  };
  const fail = async (pathname, args, status, code) => {
    const result = await request(pathname, args);
    assert.equal(result.status, status, JSON.stringify(result.json));
    assert.equal(result.json.error.code, code);
  };
  return {
    request, ok, fail,
    advance(minutes) { timestamp += minutes * MINUTE; },
    restart() {
      store.close();
      store = createPilotStore(path, { now });
      handler = createPilotHandler({ store });
    },
    async session(role, organizationId) {
      const session = await ok('/api/pilot/session', { method: 'POST', body: { role, organizationId } }, 201);
      return session.token;
    },
    async quote(token, sku = 'us-m4', quantity = 1) {
      const { quote } = await ok('/api/v1/quotes', { method: 'POST', token, body: { sku, quantity } }, 201);
      return quote;
    },
    async order(token, quoteId, idem = 'first-order', status = 201) {
      const { order } = await ok('/api/v1/orders', { method: 'POST', token, body: { quoteId }, idem }, status);
      return order;
    },
  };
}

test('an agent creates a durable order, a human pays, and an operator delivers', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const viewer = await api.session('viewer');
  const operator = await api.session('operator');
  const outsider = await api.session('buyer', 'demo-orbit');
  const catalog = await api.ok('/api/v1/catalog');
  assert.equal(catalog.demo, true);
  assert.equal(catalog.items.reduce((sum, row) => sum + row.available, 0), 8);

  const { key, token: agent } = await api.ok('/api/v1/keys', { method: 'POST', token: buyer, body: { name: 'Procurement' } }, 201);
  const { keys } = await api.ok('/api/v1/keys', { token: buyer });
  assert.deepEqual(keys, [key]);
  assert.ok(!JSON.stringify(keys).includes(agent));
  const quote = await api.quote(agent, 'kr-m6', 2);
  assert.equal(quote.totalCents, 33800);
  const order = await api.order(agent, quote.id);
  const orderPath = `/api/v1/orders/${order.id}`;
  const actions = `/api/pilot/orders/${order.id}`;
  assert.equal(order.status, 'pending_payment');
  assert.equal(order.checkoutPath, `/checkout/?order=${order.id}`);
  assert.equal(order.connection, undefined);
  assert.equal((await api.ok('/api/v1/catalog')).items.find(x => x.sku === 'kr-m6').available, 0);
  await api.fail(orderPath, { token: outsider }, 404, 'order_not_found');
  await api.fail(`${actions}/pay`, { method: 'POST', token: agent }, 403, 'forbidden');
  await api.fail(`${actions}/pay`, { method: 'POST', token: outsider }, 404, 'order_not_found');
  await api.fail(`${actions}/pay`, { method: 'POST', token: viewer }, 403, 'forbidden');
  await api.fail(`${actions}/deliver`, { method: 'POST', token: operator }, 409, 'invalid_order_status');

  await api.restart();
  assert.equal((await api.order(agent, quote.id, 'first-order', 200)).id, order.id);
  const payment = await api.ok(`${actions}/pay`, { method: 'POST', token: buyer });
  assert.equal(payment.order.status, 'paid');
  assert.deepEqual(await api.ok(`${actions}/pay`, { method: 'POST', token: buyer }), payment);
  assert.equal((await api.ok(`${actions}/deliver`, { method: 'POST', token: operator })).order.status, 'delivered');
  assert.equal((await api.ok(orderPath, { token: buyer })).order.connection.method, 'ssh');
  assert.equal((await api.ok(orderPath, { token: agent })).order.connection, undefined);
  const audit = await api.ok('/api/pilot/audit', { token: operator });
  assert.ok(audit.events.some(event => event.action === 'order.delivered' && event.subjectId === order.id));
  assert.equal(audit.events.filter(event => event.action === 'order.paid').length, 1);
  assert.ok(!JSON.stringify(audit).includes(agent));
  await api.ok(`/api/v1/keys/${key.id}`, { method: 'DELETE', token: buyer });
  await api.fail(orderPath, { token: agent }, 401, 'unauthorized');
  await api.fail('/api/v1/catalog', { origin: 'https://untrusted.example' }, 403, 'origin_denied');
});

test('the last machine is held once, stale holds expire, and expired quotes cannot order', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const outside = await api.session('buyer', 'demo-orbit');
  const first = await api.quote(buyer, 'us-m4', 2);
  const second = await api.quote(outside, 'us-m4', 2);
  const tryOrder = (token, quoteId) => api.request('/api/v1/orders', {
    method: 'POST', token, body: { quoteId }, idem: 'request-1',
  });
  const results = await Promise.all([tryOrder(buyer, first.id), tryOrder(outside, second.id)]);
  assert.deepEqual(results.map(x => x.status).sort(), [201, 409]);
  const order = results.find(x => x.status === 201).json.order;
  const winner = order.organizationId === 'demo-acme' ? buyer : outside;
  const quoteId = winner === buyer ? first.id : second.id;
  await api.fail('/api/v1/orders', { method: 'POST', token: winner, body: { quoteId }, idem: 'other' }, 409, 'quote_used');
  const otherQuote = await api.quote(winner, 'us-m6');
  await api.fail('/api/v1/orders', { method: 'POST', token: winner, body: { quoteId: otherQuote.id }, idem: 'request-1' }, 409, 'idempotency_conflict');
  api.advance(31);
  assert.equal((await api.ok(`/api/v1/orders/${order.id}`, { token: winner })).order.status, 'expired');
  await api.fail(`/api/pilot/orders/${order.id}/pay`, { method: 'POST', token: winner }, 409, 'invalid_order_status');
  assert.equal((await api.ok('/api/v1/catalog')).items.find(x => x.sku === 'us-m4').available, 2);
  await api.fail('/api/v1/orders', { method: 'POST', token: winner, body: { quoteId: otherQuote.id }, idem: 'other' }, 409, 'quote_expired');
});

test('machine stays unavailable after simulated lease end until operator resets it', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const operator = await api.session('operator');
  const reader = (await api.ok('/api/v1/keys', { method: 'POST', token: buyer, body: { name: 'Order reader', scopes: ['orders:read'] } }, 201)).token;
  await api.fail('/api/v1/quotes', { method: 'POST', token: reader, body: { sku: 'us-m4', quantity: 1 } }, 403, 'forbidden');
  const quote = await api.quote(buyer);
  const order = await api.order(buyer, quote.id);
  const actions = `/api/pilot/orders/${order.id}`;
  await api.ok(`${actions}/pay`, { method: 'POST', token: buyer });
  await api.ok(`${actions}/deliver`, { method: 'POST', token: operator });
  api.advance(30 * 24 * 60 + 1);
  const renewedBuyer = await api.session('buyer');
  const renewedOperator = await api.session('operator');
  const { order: returned } = await api.ok(`/api/v1/orders/${order.id}`, { token: renewedBuyer });
  assert.equal(returned.status, 'returned');
  assert.equal(returned.connection, undefined);
  const { machines } = await api.ok('/api/pilot/inventory', { token: renewedOperator });
  const affected = machines.find(machine => machine.sku === 'us-m4' && machine.state === 'cleaning');
  assert.ok(affected);
  await api.fail(`/api/pilot/machines/${affected.id}/reset`, { method: 'POST', token: renewedBuyer }, 403, 'forbidden');
  await api.ok(`/api/pilot/machines/${affected.id}/reset`, { method: 'POST', token: renewedOperator });
  assert.equal((await api.ok('/api/v1/catalog')).items.find(x => x.sku === 'us-m4').available, 2);
});

test('the static frontend preflights procurement without opening browser access to other hosts', async t => {
  const api = await fixture(t);
  const origin = 'http://localhost:3000';
  const preflight = await api.request('/api/v1/orders', { method: 'OPTIONS', origin });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type, Idempotency-Key');
  await api.fail('/api/v1/catalog', { host: 'outside.example:3031' }, 403, 'invalid_host');
});

test('planned regions are listed without a price or stock and cannot be quoted', async t => {
  const api = await fixture(t);
  const buyer = await api.session('buyer');
  const { items } = await api.ok('/api/v1/catalog');
  assert.deepEqual([...new Set(items.map(item => item.region))], ['us', 'kr', 'my', 'sg', 'vn', 'ae']);
  assert.equal(items.length, 12);
  for (const item of items) {
    const pilot = ['us', 'kr'].includes(item.region);
    assert.equal(item.status, pilot ? 'pilot' : 'planned');
    assert.equal(item.available, pilot ? 2 : 0);
    assert.equal(item.monthlyPriceCents, pilot ? (item.model === 'M4' ? 12900 : 16900) : null);
  }
  for (const sku of ['my-m4', 'sg-m6', 'vn-m4', 'ae-m6']) {
    await api.fail('/api/v1/quotes', { method: 'POST', token: buyer, body: { sku, quantity: 1 } }, 409, 'quote_required');
  }
  assert.equal((await api.quote(buyer, 'us-m6')).totalCents, 16900);
});

test('a database from the two-region pilot is upgraded in place', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'remotemac-legacy-'));
  const path = join(directory, 'pilot.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE catalog (sku TEXT PRIMARY KEY, region TEXT NOT NULL, model TEXT NOT NULL,
      monthly_price_cents INTEGER NOT NULL CHECK(monthly_price_cents > 0)) STRICT;
    CREATE TABLE machines (id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES catalog(sku), state TEXT NOT NULL, order_id TEXT) STRICT;
    INSERT INTO catalog VALUES ('us-m4', 'us', 'M4', 9900);
    INSERT INTO machines VALUES ('us-m4-1', 'us-m4', 'available', NULL);
  `);
  legacy.close();
  const store = createPilotStore(path);
  t.after(() => store.close());
  const catalog = store.catalog();
  assert.equal(catalog.length, 12);
  assert.deepEqual(catalog.find(item => item.sku === 'us-m4').monthlyPriceCents, 9900);
  assert.equal(catalog.find(item => item.sku === 'ae-m4').monthlyPriceCents, null);
  assert.equal(store.createQuote({ id: 'test', org: 'demo-acme' }, 'us-m4', 1).totalCents, 9900);
});

test('members register, a host lists, a renter books, staff deliver, and a partner share is recorded', async t => {
  const api = await fixture(t);
  const post = (path, token, body) => ({ method: 'POST', token, body });
  const [host, renter, staff, partner] = await Promise.all(['host', 'renter', 'staff', 'partner'].map(role => api.session(role)));
  const register = async (token, displayName, status = 201) =>
    (await api.ok('/api/v1/members', { method: 'POST', token, body: { displayName } }, status)).member;

  const terms = (await api.ok('/api/v1/membership/terms')).terms;
  assert.equal(terms.demo, true);
  assert.equal(terms.binding, false);
  assert.equal((await api.ok('/api/v1/members', { token: host })).member, null);
  await api.fail('/api/v1/listings', post('', host, { region: 'sg', model: 'M4', monthlyPriceCents: 15000 }), 409, 'member_required');

  const hostMember = await register(host, 'Harbor Racks');
  const renterMember = await register(renter, 'Acme Mobile');
  const partnerMember = await register(partner, 'Channel One');
  const staffMember = await register(staff, 'Ops desk');
  assert.deepEqual([hostMember, renterMember, partnerMember, staffMember].map(member => [member.role, member.tier, member.verified]),
    [['host', 'new_host', false], ['renter', 'guest', false], ['partner', 'applicant', false], ['staff', 'internal', true]]);
  assert.equal((await register(host, 'Renamed', 200)).id, hostMember.id);
  await api.fail('/api/v1/members', post('', await api.session('viewer'), { displayName: 'Reader' }), 403, 'forbidden');

  const body = { region: 'sg', model: 'M4', quantity: 1, monthlyPriceCents: 15000 };
  await api.fail('/api/v1/listings', post('', renter, body), 403, 'forbidden');
  await api.fail('/api/v1/listings', post('', host, { ...body, region: 'jp' }), 400, 'invalid_listing');
  const { listing } = await api.ok('/api/v1/listings', post('', host, body), 201);
  const onRequest = (await api.ok('/api/v1/listings', post('', host, { region: 'ae', model: 'M6' }), 201)).listing;
  assert.equal(listing.status, 'pending_review');
  assert.equal(onRequest.monthlyPriceCents, null);
  assert.deepEqual((await api.ok('/api/v1/listings', { token: renter })).listings, []);
  assert.equal((await api.ok('/api/v1/listings', { token: host })).listings.length, 2);

  const review = id => `/api/pilot/listings/${id}/review`;
  await api.fail(review(listing.id), post('', host, { decision: 'approve' }), 403, 'forbidden');
  await api.fail(review(listing.id), post('', staff, { decision: 'approve' }), 409, 'host_unverified');
  await api.fail(`/api/pilot/members/${hostMember.id}/verify`, post('', host, {}), 403, 'forbidden');
  await api.fail(`/api/pilot/members/${hostMember.id}/verify`, post('', staff, { tier: 'enterprise' }), 400, 'invalid_tier');
  assert.equal((await api.ok(`/api/pilot/members/${hostMember.id}/verify`, post('', staff, {}))).member.tier, 'verified_host');
  assert.equal((await api.ok(review(listing.id), post('', staff, { decision: 'approve' }))).listing.status, 'approved');
  await api.ok(review(onRequest.id), post('', staff, { decision: 'approve' }));
  assert.equal((await api.ok('/api/v1/listings', { token: renter })).listings.length, 2);

  await api.fail('/api/v1/bookings', post('', host, { listingId: listing.id }), 403, 'forbidden');
  await api.fail('/api/v1/bookings', post('', renter, { listingId: onRequest.id }), 409, 'quote_required');
  const { booking } = await api.ok('/api/v1/bookings', post('', renter, { listingId: listing.id, months: 2 }), 201);
  assert.deepEqual([booking.status, booking.rentCents, booking.depositCents, booking.depositStatus, booking.demo],
    ['requested', 30000, 15000, 'not_held', true]);
  await api.fail('/api/v1/bookings', post('', renter, { listingId: listing.id }), 409, 'out_of_stock');

  const action = name => `/api/v1/bookings/${booking.id}/${name}`;
  const deliver = `/api/pilot/bookings/${booking.id}/deliver`;
  const outsideRenter = await api.session('renter', 'demo-orbit');
  await register(outsideRenter, 'Orbit Labs');
  await api.fail(action('pay'), { method: 'POST', token: outsideRenter }, 404, 'booking_not_found');
  await api.fail(action('accept'), { method: 'POST', token: renter }, 403, 'forbidden');
  await api.fail(action('pay'), { method: 'POST', token: renter }, 409, 'invalid_booking_status');
  assert.equal((await api.ok(action('accept'), { method: 'POST', token: host })).booking.status, 'accepted');
  await api.fail(action('pay'), { method: 'POST', token: renter }, 409, 'verification_required');
  await api.ok(`/api/pilot/members/${renterMember.id}/verify`, post('', staff, {}));
  const paid = (await api.ok(action('pay'), { method: 'POST', token: renter })).booking;
  assert.deepEqual([paid.status, paid.depositStatus], ['paid', 'held']);

  await api.fail(deliver, { method: 'POST', token: host }, 403, 'forbidden');
  await api.fail(deliver, post('', staff, { partnerMemberId: partnerMember.id }), 409, 'partner_unverified');
  await api.ok(`/api/pilot/members/${partnerMember.id}/verify`, post('', staff, { tier: 'certified_partner' }));
  const delivered = (await api.ok(deliver, post('', staff, { partnerMemberId: partnerMember.id }))).booking;
  assert.deepEqual([delivered.status, delivered.partnerMemberId], ['delivered', partnerMember.id]);
  assert.deepEqual((await api.ok(deliver, post('', staff, {}))).booking, delivered);
  await api.fail(action('cancel'), { method: 'POST', token: renter }, 409, 'invalid_booking_status');

  const amounts = async token => Object.fromEntries((await api.ok('/api/v1/settlements', { token })).settlements
    .map(row => [row.kind, [row.amountCents, row.status, row.demo]]));
  assert.deepEqual(await amounts(staff), {
    platform_fee: [3000, 'demo_recorded', true], host_payout: [27000, 'demo_recorded', true], partner_share: [1500, 'demo_recorded', true],
  });
  assert.deepEqual(Object.keys(await amounts(host)), ['host_payout']);
  assert.deepEqual(Object.keys(await amounts(partner)), ['partner_share']);
  await api.fail('/api/v1/settlements', { token: renter }, 403, 'forbidden');
  assert.equal((await api.ok('/api/v1/bookings', { token: partner })).bookings[0].id, booking.id);
  assert.deepEqual((await api.ok('/api/v1/bookings', { token: outsideRenter })).bookings, []);

  const reviews = `/api/v1/bookings/${booking.id}/reviews`;
  await api.fail(reviews, post('', partner, { rating: 5 }), 403, 'forbidden');
  await api.fail(reviews, post('', renter, { rating: 6 }), 400, 'invalid_review');
  assert.equal((await api.ok(reviews, post('', renter, { rating: 5, comment: 'Ready on time.' }), 201)).booking.reviews.length, 1);
  await api.fail(reviews, post('', renter, { rating: 4 }), 409, 'review_exists');
  assert.deepEqual((await api.ok('/api/v1/bookings', { token: host })).bookings[0].reviews, []);
  assert.equal((await api.ok(reviews, post('', host, { rating: 4 }), 201)).booking.reviews.length, 2);
  const rated = (await api.ok('/api/pilot/members', { token: staff })).members;
  assert.deepEqual(rated.find(member => member.id === hostMember.id).rating, { count: 1, average: 5 });
  assert.equal((await api.ok(`/api/pilot/members/${hostMember.id}/verify`, post('', staff, { tier: 'superhost' }))).member.tier, 'superhost');
  const audit = (await api.ok('/api/pilot/audit', { token: staff })).events.map(event => event.action);
  for (const event of ['member.registered', 'listing.approved', 'booking.delivered', 'review.created']) assert.ok(audit.includes(event), event);
});

test('member roles stay inside their permissions and the purchase flow still works for the new roles', async t => {
  const api = await fixture(t);
  const [host, renter, staff, partner, buyer] = await Promise.all(['host', 'renter', 'staff', 'partner', 'buyer'].map(role => api.session(role)));
  await api.fail('/api/pilot/session', { method: 'POST', body: { role: 'admin' } }, 400, 'invalid_role');
  const { token: agent } = await api.ok('/api/v1/keys', { method: 'POST', token: renter, body: { name: 'Agent' } }, 201);
  for (const path of ['/api/v1/members', '/api/v1/listings', '/api/v1/bookings', '/api/v1/settlements']) {
    await api.fail(path, { token: agent }, 403, 'forbidden');
    await api.fail(path, {}, 401, 'unauthorized');
  }
  for (const token of [host, partner]) {
    await api.fail('/api/v1/orders', { token }, 403, 'forbidden');
    await api.fail('/api/v1/quotes', { method: 'POST', token, body: { sku: 'us-m4', quantity: 1 } }, 403, 'forbidden');
    await api.fail('/api/v1/keys', { token }, 403, 'forbidden');
    await api.fail('/api/pilot/inventory', { token }, 403, 'forbidden');
    await api.fail('/api/pilot/members', { token }, 403, 'forbidden');
  }
  await api.fail('/api/pilot/members', { token: renter }, 403, 'forbidden');

  // A renter buys from the catalog exactly as a buyer does, and staff deliver as an operator does.
  const order = await api.order(renter, (await api.quote(renter, 'kr-m4')).id);
  assert.equal((await api.ok(`/api/v1/orders/${order.id}`, { token: buyer })).order.id, order.id);
  await api.fail(`/api/pilot/orders/${order.id}/deliver`, { method: 'POST', token: renter }, 403, 'forbidden');
  await api.ok(`/api/pilot/orders/${order.id}/pay`, { method: 'POST', token: renter });
  const delivered = (await api.ok(`/api/pilot/orders/${order.id}/deliver`, { method: 'POST', token: staff })).order;
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.connection, undefined);
  assert.equal((await api.ok(`/api/v1/orders/${order.id}`, { token: renter })).order.connection.method, 'ssh');

  // A buyer session is the same renter member, so an existing organization can book without a second identity.
  const member = (await api.ok('/api/v1/members', { method: 'POST', token: buyer, body: { displayName: 'Acme' } }, 201)).member;
  assert.equal(member.role, 'renter');
  assert.equal((await api.ok('/api/v1/members', { token: renter })).member.id, member.id);

  // A cancelled booking releases the machine and records no settlement.
  const hostMember = (await api.ok('/api/v1/members', { method: 'POST', token: host, body: { displayName: 'Host' } }, 201)).member;
  await api.ok(`/api/pilot/members/${hostMember.id}/verify`, { method: 'POST', token: staff, body: {} });
  const { listing } = await api.ok('/api/v1/listings', { method: 'POST', token: host, body: { region: 'us', model: 'M6', monthlyPriceCents: 20000 } }, 201);
  await api.ok(`/api/pilot/listings/${listing.id}/review`, { method: 'POST', token: staff, body: { decision: 'approve' } });
  const { booking } = await api.ok('/api/v1/bookings', { method: 'POST', token: renter, body: { listingId: listing.id } }, 201);
  assert.equal((await api.ok('/api/v1/listings', { token: renter })).listings[0].availableQuantity, 0);
  const cancelled = (await api.ok(`/api/v1/bookings/${booking.id}/cancel`, { method: 'POST', token: host })).booking;
  assert.deepEqual([cancelled.status, cancelled.depositStatus], ['cancelled', 'released']);
  await api.fail(`/api/pilot/bookings/${booking.id}/deliver`, { method: 'POST', token: staff }, 409, 'invalid_booking_status');
  assert.equal((await api.ok('/api/v1/listings', { token: renter })).listings[0].availableQuantity, 1);
  assert.deepEqual((await api.ok('/api/v1/settlements', { token: staff })).settlements, []);
});
